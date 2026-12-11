# Seasonal effect source

The snowfall in this plugin uses the **original Google Antigravity 2.38.0
renderer**, extracted from the locally installed application on 2026-12-04.
It is not an independently approximated particle animation.

| Source | Identification |
| --- | --- |
| Packaged binary | `resources/bin/language_server.exe` |
| Embedded ZIP start | Byte offset `193551885` |
| Member | `main.js` |
| Member SHA-256 | `5c455c02c5337713c3985d452f9b6bf7a476c07af6baf57f826097d41ea4dbd3` |
| Retained routines SHA-256 | `2d1a59abcd57a9c58b6ee734d474d543efdc27b437d55ac66aa3f5094f5a7356` |

`src/theme/client/runtime/antigravity-seasonal.js` preserves the statements
of `JDd`, `QDd`, and the `gEd` through `jEd` renderer section verbatim.
Only a source header and named module exports were added. A regression test
checks the retained code's hash.

This preserves the original 34 flakes, seeded randomness, drift accumulation,
edge curvature, light/dark palettes, puff physics, and date gate:
**December 2026 through all of January 1, 2027**. Outside that period no canvas
is mounted. The adapter checks the next local midnight so a running application
can enter and leave the seasonal period without a restart.

`seasonal-snow.ts` adapts the official component's lifetime to Harness. It keeps
the original geometry: a 124px canvas, 16px overhang on each side, top offset
−101px, and ridge `{ x: 11, y: 96, w: composerWidth + 10 }`. It preserves the
original 33ms falling cadence, native-frame-rate puffs, `.05s` delta clamp,
typing puff `(5, .74)` with 90ms admission, and clear puff `(22, .04)`.

The original React shell's Tailwind positioning is expressed in plugin CSS.
Harness owns configuration and composer text. The plugin supplies one switch,
follows the active composer, retains particle state during navigation, stops
when hidden/offscreen, and releases its observers and frames on disable or
unload. Reduced motion renders the original static snow ridge.

Obsidian Prism beta.10 also supplies a snow-coverage-aware mist/dust/flake shed
layer. `src/theme/client/runtime/upstream-snow-shed.cjs` retains its 64-column
ridge sampler, caret-local weighting, burst thresholds, particle-count formulas,
radial sprites and motion physics from
`src/runtime/holiday-snow-enhancer.js` at commit
`6a8919dd41ee5db907692d79cbf7094f18787456` (source SHA-256
`c4b6e67040d1cb3e96b87dc8716380668a0e9290098788524be9ada1c1c0d14c`). The
native adapter samples its own origin-clean seasonal canvas, creates the shed
canvas only above the upstream 0.04 snow threshold, and removes it when the
particles finish or the surface is suspended. It does not intercept a foreign
host RAF, pointer listener or canvas; those owners and surfaces are absent from
Harness. GPL attribution and modification scope are listed in
[THIRD_PARTY_NOTICES](../THIRD_PARTY_NOTICES.md).

The [source-segment review](upstream-evidence/snow-enhancer-source-review.json)
assigns all 797 lines of the pinned enhancer to eleven contiguous, hashed
segments. It records retained algorithms, native lifecycle replacements and
foreign-owner exclusions separately. Native capture listeners include keyboard
activity, so arrow keys wake the idle canvas even when the editor stops event
propagation. The shared observer uses the 110ms busy cadence during native
streaming, for 200ms after wheel or scroll events, and while an explicit busy
marker is active. The [DOM bus source review](upstream-evidence/dom-bus-source-review.json)
records how Harness owns these signals.

The local source investigation also inspected `resources/app.asar` using REA.
That archive contains the Electron shell; the seasonal UI is in the binary's
embedded web bundle. The full binary and web bundle are not included here.
The retained Google routines are identified separately from the licensed
Obsidian Prism source in [NOTICE](../NOTICE) and
[third-party notices](../THIRD_PARTY_NOTICES.md).
