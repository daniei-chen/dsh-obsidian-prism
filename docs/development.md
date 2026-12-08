# Plugin development

English · [简体中文](development.zh.md)

## Requirements

Use Node.js 24+ and pnpm 11.7.0. An existing Harness `0.2.2-rc.5` installation is the verified integration target. No Harness source checkout or replacement CLI is required.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm pack
```

`check` validates the core settings, schema, release, layout and Chat policy types, runs the plugin tests, builds both entries and fourteen deferred chunks, and checks package registrations and documentation links. Browser adapters are compiled by esbuild and verified with the installed-host acceptance below. The generated `lib/` and `.tgz` files remain ignored by Git.

## Source layout

| Path | Purpose |
| --- | --- |
| `src/` | Native Host/Client entries, configuration bridge and layout adapters. |
| `src/theme/` | Plugin-owned visual modules, local services, and the retained licensed theme assets. |
| `assets/`, `locale/` | Transparent whale identity and native plugin descriptions. |
| `tests/` | Plugin unit tests and installed-host browser acceptance. |
| `scripts/` | Build, isolated test launcher and package verification. |
| `docs/` | Installation, development, verification and screenshots. |

Filesystem fixtures use `PRISM_TEST_TMP`, which must be outside a Git checkout and protected OS directories. The default is a sibling `.dsh-prism-test-temp` directory. CI sets an isolated runner temporary directory. Unit tests use deterministic local services and do not send real model requests.

## Test an installed package

Install the generated tarball into an isolated Harness `web` profile and run that existing application. The native smoke requires a Chinese-language fixture with populated demonstration chats. It checks controls, telemetry, effects, companion stacking and six conversation switches, plus the plugin icon and top update panel.

```sh
pnpm exec playwright install chromium
```

Set `PRISM_PROBE_URL` to that fixture's authenticated loopback URL, optionally set `PRISM_PROBE_OUTPUT` to a screenshot directory, then run `pnpm run test:native`. Ordinary native runners accept only isolated ports 5189/5193. The separate DS Bot runner accepts only 5194. Do not use an everyday desktop profile on those ports.

`pnpm run test:native:host-perf` starts and stops its own isolated native web host
on reserved port **5195**. Set `PRISM_PERF_TEST_HOME` to a populated Chinese-language
synthetic profile inside `.artifacts/`, with the current package installed. It
verifies the three installed entry files and four feature chunks against the current build, then checks
late/class-changed animations, actual CSS pause/resume, performance-mode blur
exemptions, real editor input, disable cleanup and unavailable quota controls.
The blur signal is synthetic; this does not measure OS desktop focus or frame
rate. The runner blocks model submissions and keeps authentication URLs out of
its output. Do not share this profile with a running application.

`pnpm run test:native:studio` also owns the isolated host on **5195**. Set
`PRISM_STUDIO_TEST_HOME` to a synthetic profile under `.artifacts/` whose only
test provider points to `http://127.0.0.1:5192`. The runner owns that local model
port, so do not start the separate Messages fixture at the same time. It checks
installed bytes, actual chunk requests, desktop/390px expansion, saved mode
instructions, seven actual local system-prompt requests, a complete host restart,
Code isolation and the independently loaded enhancer/focus/context lifecycle.
It adds synthetic sessions and retains their instruction snapshots in this test
profile; it never submits to an external provider. Run sequentially with host-perf.

`pnpm run test:native:chat-tools` uses the same isolated profile requirement and
owns **5195/5192** sequentially with Studio and host-perf. It adds a native tool
fixture through a test-only patch under the output folder. It checks actual
declarations, denied global/scope-local tool calls, executed exact extra/MCP
names, rule-context admission, per-session policy freezing after edits/restart,
current-session schedule enforcement, zero-tools, Code and desktop/390px editor
geometry. Three real local Streamable HTTP MCP servers on **5196** exercise discovery,
instructions, tool calls and resource requests. A complete executor restart adds
the native Node PTC runtime and checks actual nested calls and zero-tools. Standard
delegation/customization exclusions, explicit skill injection, native file reads,
in-workspace writes, denied outside writes and denied sandbox escalation are covered.
The runner temporarily points only the synthetic profile's workspace at its output
directory and restores that workspace file on exit. Code PTC selects the native
read-only preset because this machine's inherited workspace ACL rejects a writable
process grant; the Windows PTC runtime reports partial enforcement. Tests never
change OS ACLs or weaken the sandbox. The PTC completion wait allows the native
120-second execution deadline plus Windows process drainage, and checks the exact
invocation's error status in the model continuation. Byte checks require the current main client
and Host entry in the manager-installed package. See [Chat policies](chat-policies.md).

`pnpm run test:native:beta10` owns **5195** with
`PRISM_BETA10_TEST_HOME` pointing to the same populated synthetic profile. It
compares every installed JavaScript chunk with the current build and uses the
saved 1,800-line `Prism local content acceptance.` reply. Trusted mouse/key input
checks middle-button hold/cruise, deadzones, cancellation, real route changes,
editor/link protection and disable/re-enable. Transparent Canvas/WebGL observers
record actual aura draws for balanced idle, performance idle, motion-off and
controlled blur/focus. These are renderer measurements, not a hardware FPS or
operating-system focus guarantee. No model service is started and prompt submissions
are blocked. Settings and the synthetic draft are restored on exit.

`pnpm run test:native:boundaries` also owns **5195**, using
`PRISM_BOUNDARIES_TEST_HOME`. It compares authenticated storage responses with
independent `fs.stat` sizes for the synthetic profile's current JSONL generations,
without reading logs or headers. It checks off-state requests, authorization,
GET-only behavior, cache/manual refresh and no background polling beyond the
30-second TTL. A delayed real response and an injected HTTP 503 verify that the
last successful statistics and timestamp remain visible until a real native retry
succeeds. Real native terminal tabs exercise guide hide/restore, unchanged
tab IDs/resource occurrences, keyboard navigation, direct terminal typing without
executing a command, reload persistence and 390px layout.
Only tabs created by the runner are closed. `--preflight-only` checks bytes and
the independent file inventory without starting a Host. Run both suites sequentially
with Studio/chat-tools/host-perf; they never use the everyday profile.

`pnpm run test:native:translation-cache` owns **5195** with
`PRISM_TRANSLATION_TEST_HOME` pointing to that synthetic profile. The saved RC8
chat must contain its real thinking process and disclosure. Every installed JS
file is byte-checked. Only translation/get-config replies are deterministic browser
fixtures; the native disclosure, route remount, MutationObserver, microtask and
first animation frame remain real. The runner checks warm-cache reuse, original
markdown/icon node ownership and disable/re-enable, blocks prompt submissions,
restores settings and stops its owned Host. This does not measure real translation
quality, OS paint time or end-to-end provider latency. Run sequentially with the
other 5195 suites; set `PRISM_TRANSLATION_OUTPUT` for evidence.

Seasonal acceptance fixes the browser's date inside the original official
holiday window, leaving animation time and the Host clock unchanged. It also
checks painted pet canvases after window blur and intercepts only the isolated
model-catalog response to test browsing a second provider without a selection.
The actual renderer's source and original algorithms are recorded in
[seasonal source](seasonal-source.md).

`pnpm run test:native:browser` checks the right-hand guide, a real local website,
both saved link destinations, title-row colors and the 390px layout. It accepts
only isolated 5189/5193 ports. Enable the shipped `ui-sidebar-browser` row in
this fixture; Web leaves it off by default, while Desktop supplies the browser.
The test starts its own local website and makes no model requests.

`pnpm run test:native:settings` exercises the native settings form, all segmented
choices, real compact-row and placeholder changes, home layouts, the original
whale's painted pixels, translation, nine locales and native font presets.
`pnpm run test:native:controls` supplements it with all companion and habitat
choices, scene presets, seasonal teardown, custom fonts and JSON download/import.
`pnpm run test:native:telemetry` verifies real metric selection, speed-card
routing, all saved preference fields and ordered panels at desktop/390px widths.
`pnpm run test:native:typography` changes native UI/terminal fonts and sizes,
opens a real xterm view, checks independent panel/prose sizing, and restores
the original native appearance after upstream-config and JSON round trips.
The controls and scroll runners need a synthetic chat titled
`Prism local content acceptance.` with the long-code fixture below.

`pnpm run test:native:adaptation` checks the original periodic keyboard against
the native catalog, actual keyboard selection, channel persistence, project
partitions and isolated Chat permissions. `pnpm run test:native:dsbot` requires
DS Bot 0.4.7 in a separate synthetic profile; it creates a test Bot and checks
new/draft/empty/narrow input geometry, native voice controls and visible pets.
`pnpm run test:browser:context` bundles the real telemetry component with explicit
synthetic samples, then checks upstream WebGL water, moving whale/spout, dark
appearance, exact motion-off pixels, zero/unknown/critical capacity and disposal.

`pnpm run test:native:services` creates real local PNG/WebM fixtures outside
the checkout and verifies wallpaper placement, media controls, reload/re-enable,
peer-window configuration and Lexical prediction acceptance. Only prediction
output is intercepted. `pnpm run test:native:scroll` checks actual smooth/instant
tail navigation, wheel interruption, native follow ownership and Studio focus
return. Run these settings-mutating suites **sequentially per profile**; independent
profiles may run in parallel. Their changes are confined to the synthetic profile.

`pnpm run test:native:sidebar-scroll` temporarily adds synthetic session rows in
the browser DOM, scrolls the native project tree and asserts that app navigation,
the project heading and outer sidebar stay pinned. It changes no stored profile data.

`pnpm run test:native:attachments` drops real text/PNG disk fixtures using
Chromium's trusted input. It checks the native upload response, exactly one
upload per drop, previews and removal over both conversation and composer, on
new and existing chats. Files stay outside the checkout and no model request
is sent. This browser check does not reproduce Explorer-to-Electron OLE transfer.

See [adaptation status](adaptation.md) for the upstream comparison and the
difference between a saved choice, an observed runtime effect and an unported feature.

`pnpm run test:native:performance` profiles the installed Windows desktop in six
scenes: home idle/pointer, conversation idle/switching, typing and local streaming.
Set `PRISM_DESKTOP_TEST_HOME` to a populated synthetic profile inside `.artifacts/`
and start `tests/fixtures/native-messages.mjs` on 5192. The runner requires that
local provider, records JS/layout time, frame intervals, long tasks and CPU profiles,
and rejects a recurring stop-button mutation loop. Compare builds with identical
settings, density and display size. Background throttling is disabled only for this
isolated test window so focus changes during automation do not corrupt the sample;
these results are not a hardware-independent FPS or background-window guarantee.
All diagnostics remain ignored by Git. See [performance verification](performance.md).

`pnpm run test:native:resilience` checks first paint against an opposing OS
theme with client modules blocked, snow/card/pet layering with composer
restyling off, long model labels, stable effort-menu width and three complete
theme enable/disable cycles. `pnpm run test:browser:caret` independently checks
real Chromium reference-chip and whitespace geometry at 100/125/150/200% DPI.

`pnpm run test:native:content` submits one actual streamed response to
`tests/fixtures/native-messages.mjs` on the reserved local model port 5192.
Set `PRISM_CONTENT_HOME` to the fixture home inside this checkout's `.artifacts/`;
the runner verifies the local provider before sending. It checks all 20 columns
and 24 rows of a wide table, keyboard/horizontal reachability in split view,
an unchanged 1,800-line code block, and native menu hit testing.

`pnpm run test:native:soak` runs settled route, telemetry-menu, model-menu and
theme-lifetime cycles in a separate populated synthetic profile. Its default
duration is one minute. Set `PRISM_SOAK_DURATION_MS` for a longer real-time run
and `PRISM_SOAK_INTERVAL_MS` (100–30000ms) for pacing. It writes a live state
file and sampled DOM/listener/collected-heap counts under the output directory.
The fixture must have conversation glow and the quad-minis roster enabled.
Long runs also check painted companions after 50 seconds of simulated visible
window blur. These controlled browser checks do not establish native OS window
focus behavior or a cross-device performance guarantee.

## Release

`pnpm run test:browser:pets` measures the painted feet of all four main and three
miniature companions at 100/125/150/200% device scale and desktop/390px widths,
including resting poses, original stacking, toss and landing. Screenshots and
coordinate evidence stay in `.artifacts/companion-baseline`.

Keep `package.json`, `src/theme/shared/prism-release.ts` and the locale descriptions aligned. Build and test before creating `dsh-obsidian-prism-<version>.tgz`; include its SHA-256 checksum in the GitHub Release. The package name, asset filename and release URL pattern are the persistent upgrade channel. A published release and its tag are immutable; later source maintenance stays on `main` until the next version.

Additional acceptance: `test:native:runtime` exercises original enhancement/restore/conflict, focus, context safeguards and editable clean-restart briefs without model requests; `test:native:power` uses deterministic battery signals; `test:native:custom-css` checks actual styling, hot reload and conflicts. `test:native:desktop-attachments` enables strict input focus and performs eight real Explorer OLE drops plus route/restart reference-draft recovery in an isolated Windows desktop profile. Never share its profile with the daily application.
