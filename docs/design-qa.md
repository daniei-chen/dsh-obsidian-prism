# Visual acceptance · upstream adaptation

Reviewed on December 5, 2026, against the supplied screenshots and
[Obsidian Prism at f9294d6](https://github.com/RMvdesi/obsidian-prism/tree/f9294d6bb617ed45a1830b441ac5e1ca2795d6b7).
The recorded states pass visual and browser acceptance in the isolated Harness
`0.2.2-rc.5` profiles. This records the adaptation shipped in v0.0.6; previous
release assets are unchanged.

## Context bottle

| Reference | Implementation | Observed result |
| --- | --- | --- |
| Upstream reference places a physical water vial to the left of the context readings. The requested change is an upright bottle containing a little whale. | Directly retained `vial-core.js`: its 24-node shallow-water solver, optical shader, meniscus, bubbles, droplets, scale and fallback. The native adaptation changes the glass outline and adds the existing Deepy artwork and spout. | A 284 × 216px panel, with a 72 × 165px canvas, opens 8px above the composer. The bottle has a cork, upright neck, shoulders and a wider body. |
| Water should move rather than act as a static fill bar. | Original WebGL simulation and pointer agitation; a swimming whale and periodic spout are clipped to the vessel. | Two captures 5.6 seconds apart differ. Motion off produces identical pixels. Light and dark glass were inspected. |
| Actual usage controls the level. | Real zero/full levels; the upstream default capacity is removed. | Half, empty, unknown and 92% states pass. Missing capacity shows empty glass and explicit missing-data text, without invented ticks or occupancy. |
| A rendering failure must not break the card. | Retained 2D fallback and restoration of the React-owned canvas. | Simulated WebGL loss switches to 2D and restores WebGL. Escape removes the canvas/controller. The card fits inside a 390px viewport. |

![Actual context panel with an explicitly synthetic half-full sample](images/prism-context-bottle.png)

The sample above deliberately supplies a 200k capacity to exercise the physical
level. The installed native fixture supplies no context capacity, so its actual
card shows an empty bottle and the missing-capacity message.

## DS Bot composer

The supplied failure screenshot shows a composer collapsed into a narrow
vertical strip. DS Bot's hero wrapper used automatic width while Prism's size
isolation removed the empty editor's intrinsic width. The correction is scoped
to the native DS Bot composer and gives its wrapper an explicit full width.

On DS Bot 0.4.7, new-Bot, draft and cleared-draft states measured **807 × 61px**
with the Bot settings sidebar open. At **390 × 844px**, the native input measured
**268 × 95px** and retained its addition and voice controls. Snow, background and
painted companions remain visible; the composer contains no Prism usage, cache
or context buttons. A transient native remount during Bot creation is awaited
before geometry is measured.

## Search, focus and reading surfaces

| Requested behavior | Browser evidence |
| --- | --- |
| White main area and caption, only a faintly gray sidebar. | Native smoke samples `#ffffff` for the reading surfaces and `#fcfcfc` for the sidebar. The user-requested color changes are intentional differences from upstream Crystal. |
| No blue ring around model controls or duplicate search focus outlines. | The focused model trigger has `box-shadow: none`; a quiet neutral keyboard cue remains. The native guide search is checked in light/dark and at 390px. |
| No recent-history function. | The guide renders no recent list and does not record recent visits. Native tools and both configured web-link destinations remain functional. |
| Compact cards close to the input without pet avoidance. | Speed/cache remain bounded to 232px width and 186px height; the context bottle uses the separate 284 × 216px layout. Placement remains 8px above the composer. |

## Model selection and continuous effects

The original periodic keyboard opens with the real native catalog. Acceptance
changes the actual selected model to Pro, then changes its effort to Max while
the keyboard stays open, and closes with Escape. Native temporary save locks
serialize selection without prematurely dismissing the upstream controls.

Six existing-chat switches preserve the exact horizon snapshot, the same canvas
and the same companion actors, with zero entrance veils. The original seasonal
layer and all seven painted companion canvases survive visible-window blur.
New-chat choreography is tested separately from existing-chat continuity.
The final installed candidate additionally completed 104 settled route/menu
cycles and one full theme reset in three minutes, with zero page errors.

## Plugin details and settings

The public detail screenshot is captured from the installed plugin, using
synthetic demonstration content. The update card precedes the introduction;
the transparent whale, feature summary, native settings entry and upstream
credit follow the README's restrained theme palette.

![Actual plugin introduction](images/prism-detail.jpg)

Light/dark detail views were inspected at **1440 × 1000px** and **390 × 844px**.
The narrow card measures **350px**, ends at **370px**, and the document remains
**390px** wide. The focused model has no blue shadow. The native click-to-play
whale retains its original animation and is tinted by the selected theme.

The settings runner exercises 40 segmented groups. Behavior checks supplement
saved-state checks with actual row heights, placeholders, home layouts,
translation, locales, fonts, companions, wallpaper decoding and scrims,
prediction acceptance, peer-window updates, reading motion and configuration
round trips. See [functional coverage](adaptation.md) and
[verification](verification.md) for the exact scope and remaining host limits.

## Evidence and limits

Local evidence is retained under ignored `.artifacts/`: `native-final-22`,
`adaptation-22`, `dsbot-18` (final rerun using candidate 22),
`context-bottle-browser`, `design-qa-final-22` and the corresponding suite logs.
Only the clean synthetic bottle/detail images above are committed. Profiles,
authentication URLs, debug packages and investigation dumps remain outside Git.

All model responses are deterministic local fixtures. This Windows Chromium
review does not establish macOS/Linux desktop behavior or native OS focus
behavior. Unavailable Antigravity quota/process data and the application-exit
archive hook remain explicitly documented; no nonfunctional setting is exposed
for them.

## Sidebar and update completion

The v0.0.6 installed-browser test temporarily expands a project tree with
synthetic rows, scrolls over the list and verifies that app navigation, the
project heading and outer sidebar grid retain their original screen positions.
The DOM-only rows disappear when its isolated browser closes.

The v0.0.4-to-v0.0.5 replay installed the exact package and changed the profile
dependency, but the already-running Harness reported a hot-enable failure until
restart. v0.0.6 handles that native outcome as a confirmed pending restart only
when the exact bundle, version, changed flag and `enable` stage match. A failed
package transaction keeps its original diagnostic.
