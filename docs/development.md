**v0.1.2, release candidate.** The pinned beta.10 check passed **4,369 tests in 285 files** with type checking, build and package verification. On isolated Harness 0.3.0-rc.4, the same 18 installed JavaScript files passed **82 distinct functional checks**: companion lifecycle 16, Host translation/configuration conflict 2, custom CSS 11, sidebar/browser 18, code folding 4, update/check 5 and 26 Host services. Add Plugin and cold restart added four installation checks; all 30 archive files matched. Archive size: 2,814,359 bytes; SHA-256: `5abdea9134d5ebeec240bd5bc47ce672b699cd7a31c5dc248081f16a141ddfb7`. [Installed evidence](upstream-evidence/native-v0.1.2.json) · [Archive receipt](upstream-evidence/release-v0.1.2.json). `completeParity:false` remains.

**v0.1.1, published.** [Release page](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.1.1). The pinned beta.10 check passed **4,331 tests in 283 files** with type checking, build and package verification. On isolated Harness 0.3.0-rc.3, the same 18 installed JavaScript files passed **162 distinct functional checks**: mascot lifecycle 16, settings/translation boundaries 2, wallpaper 56, custom CSS 11, sidebar/browser 24, update/Inspector 5, rc.3 semantic tokens 3, Host boundaries 19 and 26 Host services. Add Plugin and cold restart added four installation checks; all 30 archive files matched. Archive size: 2,807,279 bytes; SHA-256: `d655c4e5bfd004c102668e4c49b9ab4bbdffb4968c5602a848a136e8669103a8`. [Installed evidence](upstream-evidence/native-v0.1.1.json) · [Archive receipt](upstream-evidence/release-v0.1.1.json). `completeParity:false` remains.

**v0.1.0, published.** The pinned beta.10 check passed **4,310 tests in 282 files** with type checking, build and package verification. The final 2,796,652-byte archive passed 192 distinct installed functional checks on isolated Harness 0.3.0-rc.3: native model trigger 2, rc.3 semantic tokens 3, update/Inspector 5, telemetry 16, sidebar/browser 24, settings search 8, native code folding 4, Worker motion 14, typography 16, custom CSS 10, mascot queue 8, wallpaper 56 and 26 Host services, plus four Add Plugin/cold-start checks. All 18 installed JavaScript files and all 30 archive files matched. SHA-256: `b92f05fa9ad4c49d85bb4220ec0ab34b17bcdb6137798270784c426b7f7398da`. [Installed evidence](upstream-evidence/native-v0.1.0.json) · [Archive receipt](upstream-evidence/release-v0.1.0.json). `completeParity:false` remains.

**v0.0.42 published retest.** [Release page](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.42). The pinned beta.10 check passed 4,239 tests in 272 files, type checking, build and package verification. Isolated Harness 0.3.0-rc.3 acceptance passed 70 distinct installed checks: native model name/menu 2, rc.3 semantic tokens 3, update/Inspector 5, telemetry 16, sidebar/browser 18 and Host services 26, plus four Add Plugin/cold-start checks. All 18 installed JavaScript files and all 30 archive files matched. Use `node tests/native-browser-isolated.mjs --model-trigger` and `--theme-tokens` against an isolated profile; both block session prompts. The broader upstream migration remains active and `completeParity:false`.

# Plugin development

**v0.0.41 retest.** The pinned beta.10 check passed 4,236 tests in 272 files, type checking, build and package verification. Isolated Harness 0.3.0-rc.3 acceptance passed 54 distinct functional checks: sidebar/browser 7 across both native link destinations, update/Inspector 5, telemetry 16 and Host services 26, plus four Add Plugin/cold-start checks. All 18 installed JavaScript files and all 30 archive files matched. Use `PRISM_BROWSER_LINK_OPENING=sidebar|new-tab` for the two isolated link-destination runs; the update suite verifies the rc.3 scoped `listBundles({ names })` call and live GitHub catalogs, while duplicate-conflict rate identity is covered by focused unit tests. The broader upstream migration remains active and `completeParity:false`.

**v0.0.40 retest.** The pinned beta.10 check passed 4,234 tests in 272 files, type checking, build and package verification. Isolated Harness 0.3.0-rc.2 acceptance passed 37 distinct functional checks: wallpaper settings/runtime swatch 5, sidebar/browser 6 and Host services 26, plus four Add Plugin/cold-start checks. All 18 installed JavaScript files and all 30 archive files matched. The focused wallpaper run injects a controlled runtime-status event to verify the installed summary swatch; the four console 503 entries are deliberate recovery fixtures. Use `node tests/native-wallpaper.mjs --runtime-status-only` and `node tests/native-browser-isolated.mjs` with separate profiles under `.artifacts`. The broader upstream migration remains active and `completeParity:false`.

**v0.0.38 retest.** The pinned beta.10 check passed 4,231 tests in 272 files, type checking, build and package verification. Isolated Harness 0.3.0-rc.2 acceptance passed 92 functional checks (wallpaper 48, sidebar/browser 18, Host 26) plus four Add Plugin/cold-start checks. Run `node tests/native-wallpaper.mjs` for the full wallpaper suite, add `--runtime-status-only` for the localized recovery state or `--opacity-drag` for the release-time slider commit. Media are synthetic; the tested Host Blob path does not imply full director parity. [Evidence](upstream-evidence/native-v0.0.38.json).

**v0.0.37 retest.** Use tests/wallpaper-selection-summary.client.spec.tsx and tests/settings-concurrency.client.spec.tsx for localized naming, draft persistence and rejection. In a disposable installed profile, node tests/native-wallpaper.mjs now exercises trusted keyboard disclosure and 390px summary bounds before opening Quick Tune for existing controls. Final pinned check: 271 files / 4,219 tests. [Installed scope](upstream-evidence/native-v0.0.37.json).

The v0.0.36 pinned check passed 4,207 tests. Current-build isolated acceptance covers wallpaper, sidebar/browser, workbench folding, settings search, custom CSS, typography, update checking, four core mascot motion checks and 26 Host checks. Full winter/Tavern/Codex native acceptance and native translation-cache acceptance remain open; see [the scope record](upstream-evidence/native-v0.0.36.json). Use disposable `.artifacts` profiles, hidden Hosts and local synthetic services; block session prompts.

The current settings-readiness regression uses an isolated Host profile. It delays the first `POST /api/settings/describe`, checks that no Prism controls or writes appear before a confirmed snapshot, then restores the Host response. A response-only fixture separately proves that `enabled: false` is shown as disabled without mutation. Run `pnpm run test:native:settings-readiness:isolated` with `PRISM_BROWSER_TEST_HOME` and `PRISM_BROWSER_OUTPUT` inside `.artifacts`.

[v0.0.34 installed results](upstream-evidence/native-v0.0.34.json) record 12 passing Horizon checks (`horizon3-horizon`) and two passing checks in the focused wallpaper run (`horizon3-drag`) on Harness 0.3.0-rc.2. The latter covers startup import and one mouse drag.

[v0.0.35 installed evidence](upstream-evidence/native-v0.0.35.json) records 42 distinct functional checks and four Add Plugin/cold-restart checks on the same isolated Harness release: seven settings-readiness checks (loading, controlled 503 recovery, malformed-descriptor retry, held-view read failure, response-only disabled snapshot and real `writable:false`), six native sidebar/browser checks, one shared legacy import, opacity and optics slider previews, and 26 cold-start Host service checks. All 18 JavaScript files matched the final archive; all 30 archive files matched in both functional profiles and the installer home. The fixed-fixture full check passed 3,633 tests in 243 files. Run the settings slice with `pnpm run test:native:settings-readiness:isolated`, sidebar/browser with `node tests/native-browser-isolated.mjs`, and wallpaper slider checks with `node tests/native-wallpaper.mjs --opacity-drag` and `--optics-drag` against the isolated profiles under `.artifacts`.

## Retest settings in v0.0.34

Use these criteria to retest the [settings changes](adaptation.md).

**Without a Host**, run the focused tests from the repository root. If you set `PRISM_TEST_TMP`, use a directory outside all Git repositories for test files and wallpaper media.

```sh
pnpm test tests/wallpaper-opacity-slider.client.spec.tsx tests/settings-concurrency.client.spec.tsx tests/wallpaper-theme-pause.client.spec.ts tests/appearance-search.client.spec.tsx
pnpm test tests/dock-config-import.client.spec.ts tests/runtime-settings-copy.client.spec.tsx
pnpm test tests/release-card-copy.client.spec.ts tests/release-card.client.spec.tsx
```

- **Opacity and restore.** Check that returning the slider to its starting value or unmounting during a drag discards the preview. A conflicting save in another window must leave the draft available for review. For the six-second Restore notification, overlap hover and keyboard focus, then release them in either order. Only the last exit should resume the remaining time (minimum 800 ms). A pending restore or a replaced notification must not restart its timer.
- **Import.** Compare a bare `{"config":{"palette":"warm"}}` with a Dock export that also includes `version: 1` and an ISO `exportedAt` timestamp. Reject mixed `config` and `settings` roots and inputs without usable preferences.
- **Nine languages.** Check that Enable preserves the literal profile name and Undo specifies deactivation or deletion. With context guard on, switching languages must leave the auto-compact threshold unchanged. With the guard off, the selector should be hidden. On the update card, distinguish check and install progress, show the restart prompt only when required and match recovery advice to the failed step. Diagnostic URLs should remain redacted.

**Installed candidate.** Use Playwright Chromium and a stopped, disposable Harness 0.3.0-rc.2 home under `.artifacts/`. Install the candidate in `profiles/web` with `lib/*.js` matching the local build byte for byte. Use a Chinese UI, enable `ui-sidebar-browser` and the native terminal, disable auto-update and allow only the synthetic provider at `http://127.0.0.1:5192`. Seed at least two saved synthetic chats with titles starting with `RC8 原生会话验收`. The first needs a transcript and an editable composer with an empty draft. Do not submit prompts. Adjust the paths below to the same Harness installation and your test home. Run the checks serially because each runner starts and stops its own Host on port 5193 for browser checks or 5195 for wallpaper. Keep fresh output outside the profile.

**Startup.** On rc.2, the initial session list can replace a settings dialog opened as soon as the sidebar appears. The settings search, typography, update, sidebar FLIP, Horizon and ripple Worker tests use [`waitForNativeSettingsBoot`](../tests/fixtures/native-settings-click.mjs). Under `[data-sidebar-root]` it waits for a native `[data-row-key^="session:"]` or Prism `[data-prism-org-session]` row matching `RC8`, `Prism queue fixture` or `Prism · 原生对话与工作区`, then for `[data-composer-card]`. Both waits check DOM attachment, so a hidden row qualifies. If the wait times out, check the seeded chats first.

```powershell
$prismInstall = 'C:/Program Files/DeepSeek Harness'
$env:PRISM_DESKTOP_EXECUTABLE = "$prismInstall/DeepSeek Harness.exe"
$env:PRISM_DESKTOP_CLI = "$prismInstall/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
$env:PRISM_BROWSER_TEST_HOME = '.artifacts/v34-synthetic'
$prismRun = ".artifacts/v34-$(Get-Date -Format yyyyMMdd-HHmmss)"
foreach ($prismFlag in '--settings-search','--typography') {
  $env:PRISM_BROWSER_OUTPUT = Join-Path $prismRun $prismFlag.Substring(2)
  node tests/native-browser-isolated.mjs $prismFlag
  if ($LASTEXITCODE -ne 0) { throw "Failed: $prismFlag" }
}
$env:PRISM_WALLPAPER_TEST_HOME = $env:PRISM_BROWSER_TEST_HOME
$env:PRISM_WALLPAPER_OUTPUT = Join-Path $prismRun 'opacity-drag'
node tests/native-wallpaper.mjs --opacity-drag
if ($LASTEXITCODE -ne 0) { throw 'Failed: opacity-drag' }
```

Check that `errors` is empty in each output directory’s `result.json`, then review the evidence for each run.

- **`--settings-search`** In `settings-search.json`, `evidence.modifiedPair` should read `开启 → 关闭` for `seasonalTouches` and `modifiedTheme` should read `跟随系统 → 深色`. At 390 × 844 the comparison and reset button must fit. Expect `themeSearchWrites: 0`, `themeResetWrites: 1`, an unchanged palette and `settingsRestored: true`. Check `themeRestored` against the original native preference.
- **`--typography`** In `native-typography.json`, check the Dock import entry in `checks`. Reload after import and again after restoring the palette. Expect `host → warm → host`. The exported native appearance and all other Prism settings must match the pre-import snapshot.
- **`--opacity-drag`** In `result.json` → `evidence.opacityDrag`, the slider started at `0.74` and previewed `0.60 → 0.40 → 0.19` on the visible WebGL `CANVAS`. Each computed CSS opacity differed from the slider value by less than `0.001`. During the drag, `writesDuringDrag: 0` and the saved opacity and revision stayed unchanged. Release, blur and a further 350 ms produced just `releaseWrites: [0.19]`. Resetting the fixture was a separate edit: `restoreWrites: [0.74]`, `restored: 0.74`.

The [drag test](../tests/native-wallpaper.mjs) checks layer styles and wallpaper `set-config` requests, not screenshot pixels or interrupted gestures. Use the focused slider and concurrency tests above for cancellation, keyboard input and conflicting saves. For Light-mode restore and stale revisions, run `pnpm run test:native:wallpaper` without the flag in a fresh output directory and inspect `evidence.lightThemePause`.

### Verify the click that opens Prism settings

With the same setup, run `node tests/native-browser-isolated.mjs --update-check` and `node tests/native-browser-isolated.mjs --sidebar-followup` separately. Give each run a fresh `PRISM_BROWSER_OUTPUT` and wait for it to exit before starting the next.

- In `update-check.json`, inspect `evidence.settingsClick`. The separate `evidence.trustedClick` records the manual Check for updates action. In `evidence.catalogs`, distinguish a live `github` read from a `controlled-empty-catalog` fallback.
- `--sidebar-followup` runs sidebar FLIP followed by the browser smoke test. Find the accepted `sidebar-flip` attempt in `port-followup.json` under `attempts`. Open `sidebar-flip.json` in that attempt’s directory and inspect every entry in `evidence.settingsClicks`.

[`clickNativePrismSettings`](../tests/fixtures/native-settings-click.mjs) uses `elementFromPoint` to find a point on the `Prism 主题` or `Prism Theme` button even while the settings panel is moving. It then calls `page.mouse.click` once.

For each record, check that `pointerdown` and `click` reached the same button and that it was the only visible button with that name in the dialog. Both events must have the same `buttonId`, with `expected` and `trusted` both `true` and `button` equal to `0`. Require `pointerdown.pointerType` to be `mouse`. Compare the two event positions with `point` and with each other. Each pair must differ by at most 1 CSS pixel on each axis.

## Retest the conversation horizon in v0.0.34

**Turn off Prism wallpaper before running `--horizon`.** Use an ordinary native chat with a live `.ag-cs-conv-aura-host` and no composer overlay. The [installed test](../tests/native-horizon.mjs) exports the original settings, then enables Faceted Composer Card (`composerRestyle`) before the first sample and keeps it on through WebGL recovery. No manual toggle is needed. The in-card glow and continuity thresholds apply only to the translucent card with this switch on. Switching it off restores the native surface.

Reuse the stopped test home and local provider from the setup above. Give `PRISM_BROWSER_OUTPUT` a fresh directory under `.artifacts/` outside the profile. Wait for the other checks to exit, then run the wrapper from the repository root.

```powershell
$env:PRISM_BROWSER_OUTPUT = Join-Path $prismRun 'horizon'
node tests/native-browser-isolated.mjs --horizon
if ($LASTEXITCODE -ne 0) { throw 'Failed: horizon' }
```

The wrapper compares the installed `lib/*.js` with the local build byte for byte, starts the isolated Host on port 5193, then stops it and restores the profile patch on exit. The horizon test blocks prompt submission and verifies the restored Prism settings by exporting them again. In `horizon.json` and `result.json`, require empty `errors`, `evidence.blockedPrompts` equal to `0` and `evidence.settingsRestored` equal to `true`.

- **Local pixels.** `evidence.pixels.<label>` lists four 32×6 patches in order. The first two lie outside the card on the left and right. The other two align with the card’s horizontal center, one 8 pixels above the viewport bottom and one inside the card at 62% of its height. Compare the rounded mean RGB channels with the glow visible and hidden. The largest absolute channel difference must be ≥5 in each of the first three patches and ≥2 inside the translucent card.
- **Continuity across the card.** In `evidence.composerField.<label>`, each cell of the 5×17 grid averages absolute RGB differences over 11×9 pixels, rounded to two decimals. A column is active if the median of its five cells (`columnMedians`) is ≥0.65. Require `activeColumns` ≥14 and `longestGap` ≤2 consecutive inactive columns.

**Recorded results.** The 12 checks produced 13 screenshot pairs. In-card differences ranged from 9 to 21. Every grid had 17 active columns and `longestGap: 0`. For `browser-hidden`, the test injected rc.2 fullscreen panel markup for the active session and moved the canvas out of its host as the browser tab became visible. The controller removed the moved canvas and restored one painted canvas after CSS alone hid the tab (`evidence.fullscreen`). This exercises the controller with simulated markup, not a live browser tab.

Check both sets of measurements for the default composer, canvas reattachment, multiline input, the top, middle and bottom of a long scroll, recovery from occlusion, `subtle` motion and the wide viewport. The test simulates scroll content height and visibility replies. It uses viewports of 2048×1114, 1680×970 and 2560×1392. After switching back to `standard` motion, inspect `evidence.rim` for both pointer positions. In the top six rows of the rim canvas, the pointer side needs at least 16 colored pixels and at least twice as many as the opposite side.

The regular control hides the whole aura host. The WebGL recovery control hides only the live canvas. Apply the same thresholds to `webgl-baseline`, `webgl-recovered-1` and `webgl-recovered-2`. In `performance` mode the test disabled `OffscreenCanvas` and canvas transfer, then forced two losses with `WEBGL_lose_context`. Both entries in `evidence.webglRecovery.losses` show a trusted event followed by a direct WebGL2 draw on a new canvas. Local samples cannot establish uniform brightness or full-frame pixel parity. Physical GPU faults and OS window occlusion were not tested.

**Retest the off state separately.** Run `pnpm test tests/horizon-mask.chromium.spec.ts`. This [offline Chromium test](../tests/horizon-mask.chromium.spec.ts) skips if it cannot find a browser executable. It records the focused card’s native styles and switches `data-ag-cs-composer` from `on` to `off`. Expect no background image and an 8px backdrop blur while on. Switching off must restore the original background color, image and backdrop filter while keeping the editor focused. The fixture also checks that an overlay, active wallpaper or a missing aura host each excludes the translucent treatment.

## Acceptance criteria for v0.0.33 on Harness 0.3.0-rc.2

[v0.0.33 installed results](upstream-evidence/native-v0.0.33.json) include the controlled inputs and limits. Generate and decode the VP8 clips in a blank context before opening the application. For consecutive command checks, clear the previous draft via keyboard and wait for both native draft indicators to clear.

For the [v0.0.33 changes](releases/v0.0.33.md), follow the isolated setup below with the candidate package and fresh `v33` profile and output paths. Run the three browser checks separately with `node tests/native-browser-isolated.mjs` and the indicated flag. For Workshop, set `PRISM_WALLPAPER_TEST_HOME` and `PRISM_WALLPAPER_OUTPUT`, then run `pnpm run test:native:wallpaper` separately on port **5195**.

### Conversation glow and device pixel ratio (DPR)

- **`--horizon`** Remove only the live canvas. Without navigation or resize, the same canvas must reattach under its original parent with no duplicate. In `horizon.json`, check `evidence.pixels` for `reattached`, `scroll-0`, `scroll-50` and `scroll-100`. In each 32×6 patch at the left, right and bottom, at least one mean RGB channel must differ by ≥5 from the hidden-glow control.
- In an isolated performance-mode page with OffscreenCanvas disabled, check `evidence.webglRecovery` after two separate `WEBGL_lose_context` calls. Require a trusted loss event, a distinct replacement canvas, a WebGL2 draw and the same three visible-versus-hidden patch checks after each loss. This tests browser recovery, not a hardware fault.
- **Recovery during a chat switch** [Simulate direct WebGL context loss](../tests/conv-aura-worker-upgrade.client.spec.ts) during a same-size switch, a loading gap and controlled occlusion. Once visible, expect one painted canvas with the original phase timestamp and no duplicate retry. In the [offline Chromium fixture](../tests/horizon-mask.chromium.spec.ts), the independent overlay keeps the native seat background. Leaving it must restore the last pixel row and the transcript fade when scrolling to the end and back.
- **Density changes** The [Worker test](../tests/ripple-worker-bridge.client.spec.ts) holds CSS size constant and simulates device DPR 1 → 2. Effective DPR changes from 1 → 2 in `quality` and 0.75 → 1.25 in `balanced`. Both must resize and repaint the held frame. `performance` stays at 0.5 with no extra messages. The [direct WebGL test](../tests/beta10-horizon.client.spec.ts) checks the conversation-only pixel budget at DPR 1.5. A 1920×540 CSS surface renders at 1279×360 in chat and 2880×810 on home. Both return to 960×240 at 640×160 CSS pixels.

### Crystal slider, settings search and Workshop

- **`--effort-settings`** Compare the active WebGL2 program's `u_reduce` split with the knob center at normal size, after simulated context restoration and during drag preview at an endpoint. Allow ≤1 CSS px. The [2D test](../tests/effort-crystal-interaction.client.spec.ts) checks every level and resizing. The rim must follow the pointer and clear beyond 56 CSS px even inside the track. Hover and preview must leave the selection unchanged. Release commits once.
- **`--settings-search`** With `sidebarRestyle` off, search for `sidebarCompact` and `sidebarNavFold`. With `composerRestyle` off, search for `placeholderStyle`. Each result must explain the prerequisite. Enter focuses and highlights the parent's selected Off button without changing either value. Check `evidence.disabledParentWrites` remains zero through highlight expiry. [Client tests](../tests/settings-scan-lifecycle.client.spec.tsx) check that enabling the parent returns focus to the requested child unless the user moved back to search.
- **Workshop** After scanning artwork `31001`, temporarily move the fixture's `motion.webm` aside before selection. `preview.png` must load with a different `activeRecentId`, the same `steamArtworkId` and an empty `steamSceneId`. Only the original video card should show ✓ and `aria-pressed="true"`. Restore the clip and select again without rescanning. The [installed test](../tests/native-wallpaper.mjs) checks the original media ID and playback, then records `videoRestored` under `evidence.workshopCoverFallback` in `result.json`. The [folder change test](../tests/wallpaper-workshop-identity.client.spec.tsx) preserves the path draft but leaves a same-ID card in the newly authorized folder unchecked until explicitly selected.

## Retest v0.0.32 on Harness 0.3.0-rc.2

Use a stopped, disposable home under `.artifacts/` with `profiles/web`. Install v0.0.32 through the native manager; installed `lib/*.js` must match the local build byte for byte. Use the Chinese UI, enable `ui-sidebar-browser`, disable automatic updates and allow only `http://127.0.0.1:5192` as the provider origin. Prepare two `RC8` chats (first with selectable prose and an empty draft) and two DeepSeek models, the selected one offering Low, High and Max. Use synthetic data only. Do not submit prompts.

From the repository root with Playwright Chromium installed, adjust both paths below. Use the executable and ASAR CLI from the same rc.2 installation. Each invocation starts and stops its own Host on **5193**. Run serially, one flag per process, with fresh output outside the profile.

```powershell
$prismInstall = 'C:/Program Files/DeepSeek Harness'
$env:PRISM_DESKTOP_EXECUTABLE = "$prismInstall/DeepSeek Harness.exe"
$env:PRISM_DESKTOP_CLI = "$prismInstall/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
$env:PRISM_BROWSER_TEST_HOME = '.artifacts/v32-synthetic'
$prismRun = ".artifacts/v32-rc2-$(Get-Date -Format yyyyMMdd-HHmmss)"
foreach ($prismFlag in '--motion-foundation','--horizon','--settings-search','--home-studio-followup','--effort-settings') {
  $env:PRISM_BROWSER_OUTPUT = Join-Path $prismRun $prismFlag.Substring(2)
  node tests/native-browser-isolated.mjs $prismFlag
  if ($LASTEXITCODE -ne 0) { throw "Failed: $prismFlag" }
}
```

Inspect each suite's `<name>.json` and `result.json` (includes installed file hashes). Keep profiles, logs and screenshots out of Git.

- **`--motion-foundation`** Check native button actions, caret visibility during selection and Chromium IME, multiline drafts, reduced motion and context commands. Expect `promptRequests: 0`.
- **`--horizon`** Compare glow on/hidden at 2048×1114, 1680×970 and 2560×1392. In each 32×6 sample (left, right, bottom), at least one mean RGB channel must change by ≥5. With standard motion, the rim's top six rows must show ≥16 colored pixels on the pointer side and ≥2× the opposite side. Long-content height is synthetic.
- **`--settings-search`** Edit `seasonalTouches`, filter modified settings and reset the field without rescanning controls. Check Enter focus, highlight cleanup on tab change and 390px layout.
- **`--home-studio-followup`** Check keyboard expansion, quota availability, 390px layout and localStorage/IndexedDB across a same-context reload (1–600 records). Inspect `evidence.scopes`: `scoped` leaves cases unverified. Native navigation may create blank sessions. Reload does not prove restart durability.
- **`--effort-settings`** Check drag preview, single release commit and remembered Low after switching models. At DPR 1, shrink the crystal by 40 CSS px and restore it: >50% of pixels must have alpha ≥128, with ≥8 RGB colors. WebGL loss/restore events are simulated when available.

Horizon and effort use controlled visibility replies (79% → 80% → 20% covered). Check that the same glow canvas survives navigation and resize, and the same star advances, pauses and resumes. These samples do not establish physical window occlusion, GPU failure or full-frame pixel parity.

## Retest v0.0.31 on Harness 0.3.0-rc.2

Use the executable and ASAR CLI from the same installed rc.2 build. In PowerShell, adjust the installation directory and the prepared test home below. Point `PRISM_DESKTOP_CLI` inside `resources/app.asar` explicitly. Leave the installed CLI intact.

```powershell
$prismInstall = 'C:/Program Files/DeepSeek Harness'
$env:PRISM_DESKTOP_EXECUTABLE = "$prismInstall/DeepSeek Harness.exe"
$env:PRISM_DESKTOP_CLI = "$prismInstall/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js"
$env:PRISM_BROWSER_TEST_HOME = '.artifacts/v31-synthetic'
$env:PRISM_MASCOT_TEST_HOME = $env:PRISM_BROWSER_TEST_HOME
$prismRun = ".artifacts/v31-rc2-$(Get-Date -Format yyyyMMdd-HHmmss)"
```

- Use only a stopped, disposable synthetic home under `.artifacts/` containing `profiles/web`. Never use the daily profile, real credentials or private chats. Install the complete v0.0.31 package through the native manager. The installed `lib/*.js` files must match the current build byte for byte.
- Use the Chinese UI, enable `ui-sidebar-browser`, turn automatic updates off and allow only the model provider at `http://127.0.0.1:5192`. Seed at least two chats whose titles start with `RC8 原生会话验收`. For the long reply, you can reuse the `Prism local content acceptance.` chat. Do not submit prompts.
- Run one command at a time from the repository root. The browser runner starts and stops its own Host on **5193**, mascot on **5195**. Wait for each to exit. Use a fresh output directory per run under `.artifacts/`, separate from the profile. Keep profiles, logs, authenticated URLs and screenshots out of Git.

### Conversation horizon: six installed checks passed

[Recorded results](upstream-evidence/native-v0.0.31.json) compare visible and temporarily hidden glow beside the composer and along the bottom edge at 2048×1114, 1680×970 and 2560×1392. Long-content height and coverage were controlled.

```powershell
$env:PRISM_BROWSER_OUTPUT = "$prismRun/horizon"
node tests/native-browser-isolated.mjs --horizon
```

1. In a light conversation, inspect both sides of the composer and the last row of pixels at the bottom of the screen. The glow should reach the edge without a pale gray or white strip. Repeat after resizing and switching existing chats.
2. Scroll a long reply down to the end and back up. Only text passing behind the composer should fade. The last line should be fully readable at the end.
3. Focus the composer, grow a draft to several lines, then clear it. The fade should follow the input height. Check that the caret, controls and companions stay visible and the input remains editable.

### Worker, update and mascot checks

```powershell
$env:PRISM_BROWSER_OUTPUT = "$prismRun/ripple-workers"
node tests/native-browser-isolated.mjs --ripple-workers
$env:PRISM_BROWSER_OUTPUT = "$prismRun/update-check"
node tests/native-browser-isolated.mjs --update-check
$env:PRISM_MASCOT_OUTPUT = "$prismRun/mascot"
pnpm run test:native:mascot
```

- **`--ripple-workers`** Check that the old canvas stays visible until the first Worker frame and switching existing chats reuses the painted canvas. Under controlled coverage of 79% → 80% → 20%, drawing should continue, pause and resume. Check fallback after a Worker error and cleanup on disable.
- **`--update-check`** In `update-check.json`, confirm `hostVersion` is `0.3.0-rc.2`, the manual `listBundles` read finds `0.0.31` and package `writes` stays empty. Check that a delayed HTTP 503 cannot overwrite the new channel result and the original channel is restored. Record `controlled-empty-catalog` separately from a live `github` read.
- **Mascot** In the mascot `result.json`, check that switching existing chats keeps the same stage, actors and canvases. Opening a new chat should play `dive-out` then `pop-in` and release the temporary overlay.

## Earlier retest notes

**v0.0.30 reproduction.** Set PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE=1 and run `pnpm test tests/beta10-conversation-optics.spec.ts tests/conv-aura-worker-upgrade.client.spec.ts tests/stream-runtime-review.client.spec.ts`. The optics fixture executes the pinned source for 1,416 inputs. On the isolated profile described below, run `node tests/native-browser-isolated.mjs --ripple-workers` then `node tests/native-browser-isolated.mjs --typography` with different output directories. Verify that the original canvas remains visible until first-frame delivery, the held route sleeps, the fallback paints once, and all three dark levels plus warm and restored color are sampled. [Scope and controlled inputs](upstream-evidence/native-v0.0.30.json).

**v0.0.29 reproduction.** With the pinned fixture required, run `pnpm test tests/beta10-horizon.client.spec.ts tests/home-ripple-foreground.client.spec.ts tests/upstream-beta10-optics.client.spec.ts tests/ripple-aura.client.spec.ts`. Check the twelve 2D reference frames, still-frame palette changes, and selection across the input boundary. On the same isolated archive, run `tests/native-browser-isolated.mjs --ripple-workers` and `tests/native-wallpaper.mjs` serially. Check the marked conversation with home disabled, the controlled 79% → 80% → 20% sequence, palette changes on one Worker, shutdown and recovery, and Host bottom-aura persistence. [Observation limits](upstream-evidence/native-v0.0.29.json).

**v0.0.28 reproduction.** Set PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE=1 and run `pnpm test tests/appearance-search.client.spec.tsx tests/font-editing.client.spec.tsx tests/native-appearance.client.spec.tsx` with beta.10 checked out at `.artifacts/upstream-prism-audit`. Compare the 34 matching aliases, then exercise IME input, failed writes, retries and stale acknowledgements.

In separate, serialized isolated runs, use tests/native-typography.mjs, tests/native-custom-css.mjs and tests/native-wallpaper.mjs with the same archive. Import a competing native font while editing; check conflict resolution, Ctrl+S and subsequent blur on the same terminal. Filter a CSS draft by native content size and back; verify DOM identity and file contents. Toggle wallpaper and check all three hints without disabling controls. These checks cover filtering and tab changes, not recovery after closing the entire settings view. [Installed observations](upstream-evidence/native-v0.0.28.json).

**v0.0.27 reproduction steps.** With the pinned beta.10 repository at `.artifacts/upstream-prism-audit`, check the [Appearance, Workspace and Mascot reviews](adaptation.md) against the segment inventory and run the focused tests:

```sh
node scripts/audit-upstream-segments.mjs --check
pnpm test tests/upstream-segment-audit.spec.ts tests/appearance-groups.spec.ts tests/telemetry-settings.client.spec.tsx
pnpm test tests/mascot-settings.client.spec.tsx tests/mascot-lite-stage.client.spec.tsx tests/mascot-roster-copy.spec.ts
```

[Installed results](upstream-evidence/native-v0.0.27.json): dark preview alpha was 9%, 20% and 27%. Compare bubble gradients before and after restoration and verify that template insertion, cancelled reload and confirmed reload leave the CSS file unchanged.

**Installed checks.** Install the matching build in stopped, disposable profiles under `.artifacts/`. Set `PRISM_MASCOT_TEST_HOME` for the mascot runner (5195) and `PRISM_BROWSER_TEST_HOME` for the browser runner (5193). Use the Chinese browser fixture with `ui-sidebar-browser` enabled and only the loopback provider at `127.0.0.1:5192`. Run sequentially, using `PRISM_MASCOT_OUTPUT` and a fresh `PRISM_BROWSER_OUTPUT` per browser run, separate from the profiles.

1. Run `pnpm run test:native:mascot`. Check arrow-key selection, disable and undo, then select the solo whale. Search `bond xp`, `star pixel` and `mascot full`. Each result should move focus without changing the whale. Press Space on the last result. At 390px check the five cards. The runner blocks `client.mascot-stage.js`, turns the dragon off in the lightweight editor and retries. The canvas and lineup should keep the dragon off.
2. Run `node tests/native-browser-isolated.mjs --typography`, then repeat with `--custom-css`. Verify one settings write for both visual accents, search `userBubbleStyle` and `terminalFont` while their groups are collapsed, and restore the original fonts on the same terminal. Check that toggling the saved stylesheet preserves the unsaved draft. Harness font changes and Prism settings are separate writes. Controlled tests cover failed writes and concurrent edits.
3. Run `node tests/native-browser-isolated.mjs --telemetry-preferences`. With `five,week,context`, press Space on Context in Modules and again in the Pulse gear menu. Expect a warning, focus and checkmark retained, no metric write, and the same exported value including hidden quota keys.

Keep the new receipts separate. Earlier Codex and CSS results cover their original builds. The tab reviews do not verify the full renderers, every search target or desktop zoom and theme packs.

**Codex acceptance.** In the isolated mascot suite use Space on the stage launcher, reload and compare workspace progress with persisted data. Press Enter on the direct entry and check focus, shared discoveries and narrow layout.

**Tavern verification.** Run `test:native:mascot` on the isolated profile. At controlled coverage of 79%, 80% and 20% the runner counts WebGL2 final passes or 2D paints on the same canvas. `tests/tavern-visibility.client.spec.ts` checks overlapping suspension, roster rollback and reduced-motion atlas repaint.

**Binding acceptance.** Use an isolated Host with two distinct loopback paths. At 390px inspect all three service labels. Disable the last service and enable a different one. Check the blank suggestion selector and zero catalog, generation or diagnostic requests before explicit selection. Only the selected catalog should receive a request afterwards. Controlled tests cover model reconciliation, write compensation, stale replies and undo conflicts.

**Profile acceptance.** The isolated enhancer Host probe verifies local filtering and two editors using one service. Observe the rejected revision before explicitly retrying a switch. The separate suggestion settings runner uses a synthetic profile and a page-local clipboard stub to exercise the draft-key controls.

**Channel race.** Run the isolated browser runner with `--update-check` and automatic updates off. The probe checks the entry and manual reads, delays a synthetic HTTP 503, switches the original preference back and blocks package writes.

**Catalog checks.** On the same disposable installation the enhancer probe tests four AI catalog responses at 390px. Model names are checked by the Host. Neither raw provider replies nor the model list appear in the diagnostic panel.

**Prompt acceptance.** The installed enhancer probe verifies the multiline save through Ctrl+S and the button at 390px. It checks independent drafts and a peer translation refresh at an unchanged revision using a synthetic thought block. IME composition and out-of-order replies use component tests.

**Two-window acceptance.** Run the installed `--verify --enhancer-host` probe on a fresh profile after Add Plugin. The second page shares its browser context. The fixture exercises automatic refresh, conflicts, cancellation, activation changes, AI catalog diagnostics, cache replacement and three prompt styles. Run the isolated `--suggester-settings` suite separately for the 5/15/30/60 minute presets.

**Enhancer.** On a fresh disposable installation run `tests/native-installation.mjs --verify --enhancer-host` for the settings and Host round trip. The fixture binds exclusively to 127.0.0.1:5192. Do not reuse a profile containing service credentials. Run `tests/native-browser-isolated.mjs --runtime-adaptation` separately for the real composer with controlled replies. Its draft checks do not exercise a live provider.

Run `node tests/native-browser-isolated.mjs --partitions` with a disposable PRISM_BROWSER_TEST_HOME under .artifacts, a loopback provider on 5192 and the demonstration workspace. It creates a blank Pure session, moves it, and restores the exported settings. Use a fresh test profile for each acceptance run. The rc.1 Host tool catalog uses scoped getAll; earlier versions use definitions. See the [receipt](upstream-evidence/native-post-v0023-partitions.json).

Run `node tests/native-browser-isolated.mjs --custom-css` with `PRISM_BROWSER_TEST_HOME` in a disposable `.artifacts` profile. The editor writes a temporary CSS file and tests an old response across a save. Never point it at an everyday profile.

**v0.0.23 validation.** Use the rc.1 desktop Host CLI inside `resources/app.asar` in a disposable web profile. Compare all 30 archive files and the 18 script digests before testing. Count the first two cold-start checks as installation and the next four as suggestion Host checks. [Receipt](upstream-evidence/native-v0.0.23.json).

**Effort client.** The isolated effort runner needs two native DeepSeek models and a four-level ladder. Check the inactive caption and exact count of selection requests, and distinguish continuously visible particles from newly revealed ones. [Receipt](upstream-evidence/native-post-v0022-catalog.json).

**Effort labels.** The pinned fixture test checks 58 source aliases. Run `tests/native-browser-isolated.mjs --effort-settings` with a zh-CN headless browser and an isolated profile. Native selection and reversal cover four real levels, while localized caption samples use an extra temporary model seat. [Verification](upstream-evidence/native-post-v0022-coexist.json).

**Suggestion settings.** Run `tests/native-browser-isolated.mjs --suggester-settings` with the isolated browser fixture for delayed catalogs, cache feedback and draft duplication. Use `tests/native-installation.mjs --verify --suggester-host` only on a fresh disposable installation after Add Plugin. This second test writes synthetic profiles and checks real gateway persistence, discovery, diagnostics and cache eviction with an exclusive localhost:5192 provider. [Evidence](upstream-evidence/native-post-v0022-suggester.json).

**DockKit selection.** Never retain the previous chip across a selection: the strip can be remounted. Match its tab and occurrence in the same current session and pane. The [installed check](upstream-evidence/native-post-v0022-glide.json) captures both glide directions, geometry, title SVG animation and cleanup on actual terminal selection.

**Hover and shortcuts.** The native form owns sidePanelHoverExpand (off by default). The isolated boundaries runner checks the 360ms seam crossing, search focus, saved preference, accessibility and 390px keyboard menu. [Installed evidence](upstream-evidence/native-post-v0022-hover.json). Use parseAudit for schema 5 compact SHA-256 ranges and status codes or older schema 2–4 records.

**Guide handoff.** The native-only setting `nativeSidebarGuide` defaults to off. Withdraw only the guide registration to return control to the host. The [installed test](upstream-evidence/native-post-v0022-guide.json) checks the native More menu, both terminal IDs and the return to Prism, without activating plugin management commands.

**Tab marks and terminal selection.** Run the boundaries suite and the isolated browser runner with `--sidebar-followup` serially. Confirm the chooser uses the built-in provider, Escape returns focus, and both terminal IDs survive launcher changes. Compare all 18 JS digests with the [candidate record](upstream-evidence/native-post-v0022-sidebar.json). Pinned tests compare role SVGs and palettes; they do not start subagents.

**After v0.0.22.** Use the isolated browser runner below with `--runtime-adaptation`, `--telemetry-preferences`, `--effort-settings`, `--typography` and `--sidebar-followup` in sequence with separate outputs. The wallpaper suite uses `--shared-size` on its own profile and checks the native HUD → gallery handoff. Compare all 18 JS digests before combining results. See the [installed evidence](upstream-evidence/native-post-v0022-bridge.json).

**v0.0.22 · December 13, 2026** On Harness 0.3.0-rc.1 the slider, selected option and composer label followed Off → Low → High → Max and back. Both the native plugin lookup and GitHub catalog returned HTTP 200. The isolated profile omitted the experimental inspector, so its launcher was checked with Chinese and English DOM probes.

Set `PRISM_DESKTOP_CLI` to the installed `resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js`. Use the isolated profile below with separate output directories. Run `node tests/native-browser-isolated.mjs --effort-settings` and then `node tests/native-browser-isolated.mjs --update-check`. Confirm the manual catalog source is `github` and the check did not install anything. [Installed checks](upstream-evidence/native-v0.0.22.json) · [Verified archive](upstream-evidence/release-v0.0.22.json)

Run `node tests/native-browser-isolated.mjs --sidebar-followup` with `PRISM_BROWSER_TEST_HOME` and `PRISM_BROWSER_OUTPUT` under `.artifacts` for [sidebar and browser checks](upstream-evidence/native-sidebar-commands.json) on one hidden Host. Observe the native AppFrame commit rather than binding a key or setting a width. The web test uses Ctrl+Alt+B with the editor focused. The periodic model picker is excluded from further migration and this runner.

**v0.0.21 · December 13, 2026** The pinned beta.10 check passed all 2,666 tests in 199 files, type checking, build and package verification. The same 18 JavaScript files passed 106 installed functional checks. Four additional Add Plugin and cold restart checks verified all 30 installed files and unchanged configuration. [Installed evidence](upstream-evidence/native-v0.0.21.json) · [Archive verification](upstream-evidence/release-v0.0.21.json)

Companions stay active on blur. In the controlled 79% → 80% → 20% coverage test, 14 scene animations held for 1.3 seconds through a new session change and resumed the dive and pop on the same canvases. Trusted pointer interactions verified the pet, donut and coffee hints. Font edits preview immediately and save after 180 ms of quiet. Font access, one Auto option and overlap ratios used controlled inputs. Headless software rendering took 3.088 to 4.848 seconds to open the 3D picker, a remaining latency concern.

All 26 files in the pinned `src/runtime` directory have continuous source reviews. Across [750 tracked paths](upstream-segment-audit.md), 72 have complete line reviews, 13 have partial reviews and 665 await review, including tools, tests and documentation. Full migration remains open with `completeParity:false`.

Run `node tests/native-browser-isolated.mjs --compat-followup` with isolated `PRISM_BROWSER_TEST_HOME` and `PRISM_BROWSER_OUTPUT` paths under `.artifacts` to run settings, effort and sidebar checks on a single hidden Host. The controlled font and Auto inputs never request OS permissions or submit prompts.

**Previous elapsed-animation build · candidate 0.0.20.** The [exact-build receipt](upstream-evidence/native-post-v0.0.20-elapsed-animation.json) records build `post-v0020-elapsed-animation-r3-18js`: the pinned beta.10 fixture passed **194 files / 2,576 tests**, type checking, build and package verification. The same 18 JavaScript files passed **84 named installed checks**: Home 6, Worker 8, browser/sidebar 6, mascot/Codex 8, periodic 8 and wallpaper 48. Add Plugin and cold restart added **4 installation checks** (2 each), for **84 + 4** recorded checks. The receipt preserves hashes and fixture limits. Home verified actual localStorage/IndexedDB writes and ready-list reload consistency; loading cache first paint was not exercised. Worker verified actual Chromium messageerror event handling, painted replacement canvases, release and controlled 79%/80%/20% pause/resume.

These results apply only to the previous elapsed-animation build. Subsequent product changes, including Auto single-option state semantics and any `host-style-index` production entry changes, require independent acceptance on their new build and are excluded from these **84 + 4** checks. The `host-style-index` investigation remains source review only: the current Harness uses hashed CSS Modules and has no `compiled_tailwind.css`, so that upstream entry does not establish a working production port.

In that build, periodic opts into `elapsedAnimationTime:true`: short effects follow unpaused elapsed time, springs use at most ten stable 50ms substeps and each frame draws once. It preserves shaders, artwork and native model-write ownership. Nine renderer and ten picker integration regressions passed, and the recorded periodic installation group passed 8 functional checks with model, settings and navigation restoration. In headless software rendering, the two 3D opening observations were **3.636 and 6.300 seconds**, and the six 3D selection input-to-picker observations ranged from **4.35–6.92 seconds**. The 0.34-second minimum in the combined opening range belongs to standard mode. These functional timings retain an explicit latency limitation and do not establish hardware performance or whole-renderer parity; the older r2 timeout/model-restoration failure remains preserved as a diagnostic. These bounded results do not establish complete upstream migration; **completeParity:false**.

**Candidate 0.0.20 source status.** Complete, continuous source-segment reviews at beta.10 commit `6a8919dd41ee5db907692d79cbf7094f18787456` cover [Home Studio](upstream-evidence/home-studio-runtime-review.json), **684 lines / 41 segments** across expansion (523) and storage (161); [Codex](upstream-evidence/mascot-codex-runtime-review.json), **688 lines / 22 segments**; and [Ripple Worker](upstream-evidence/ripple-worker-runtime-review.json), **333 lines / 19 segments**. Each review retains raw source identities, segment hashes, native mappings and differences. Source coverage is not complete implementation or installed acceptance. Named-group results above belong to the previous elapsed-animation build; its periodic group is accepted with explicit software-rendering latency limits. Keep **completeParity:false**. The v0.0.20 and earlier results below retain only their historical build scopes.

Home work covers retained expansion/cancellation, rapid reversal ARIA, preference synchronization, motion-off settlement, real quota tracks and capability-backed refresh. Its active cache path is `src/client.tsx` → `NativeHomeUsageCache` → `HomeStudioStorage`, using bounded localStorage/IndexedDB persistence. Browser reads and new saves require ready native settings and `enabledStudio` (`enabled && homeLayout === 'studio'`). Disabled/classic still publishes native telemetry and fences late hydration; already captured private writes may finish. Harness `sessions.list` remains authoritative: ready records replace cache contents, loading admits only exact current native identity/projection matches, and an already-ready list needs no forced cache read. This entry does not use an independent history collector or import a foreign session/scope bridge, cold folding or archive semantics. Ready-list reload and actual browser writes have the bounded installed receipt above; loading hydration and early first paint remain unexercised.

Codex work preserves artwork, CSS and lazy loading while correcting focus/Tab/Escape, translated shell labels, host-modal exceptions, independent instance/style cleanup, stage restoration and activation retry. Host modal label updates remain limited by its interface. Worker work corrects probe/retry generation fences, commands and cell snapshots before ready, first-frame notification, initialization fallback and teardown. Native CPU simulation, scheduling and occlusion ownership remain. Focused VM/jsdom tests do not certify actual GPU behavior or these changes' combined installation.

Periodic work opts into `deferInputRendering:true` and `elapsedAnimationTime:true` only through the native adapter. Input draws share a pending rAF after initial render. Short effects use active elapsed time while springs remain bounded to at most ten 50ms substeps and one render per rAF; hidden/explicit pause does not accumulate wall time. Generic renderer callers retain beta.10 timing by default. The [renderer suite](../tests/periodic-render-scheduling.client.spec.ts) covers rendering contracts; the [picker integration suite](../tests/periodic-picker-scheduling.client.spec.ts) runs the real adapter/mount/open with a mock renderer factory to check option forwarding, opening after resize/state/intro, rapid updates retaining the opening callback, pause and cleanup. These suites do not measure GL or layout latency. They can be reproduced without a build or Host:

```sh
pnpm test tests/periodic-render-scheduling.client.spec.ts tests/periodic-picker-scheduling.client.spec.ts
```

The r2 3D timeout and restoration failure remain preserved as diagnostics. The previous elapsed-animation build passed eight periodic picker functional checks across 2D and 3D with exact model/settings/navigation restore. In headless software rendering, its two 3D openings took 3.636 and 6.300s, and six selection input-to-picker observations ranged from 4.35–6.92s. These uncontrolled functional timings do not establish hardware performance or whole-renderer parity; 3D still has visible latency. Full bounded results: [candidate 0.0.20 elapsed-animation receipt](upstream-evidence/native-post-v0.0.20-elapsed-animation.json).

[v0.0.20 installed checks](upstream-evidence/native-v0.0.20.json) · [Sidebar motion review](upstream-evidence/sidebar-flip-followup.json). 184 files and 2,407 tests passed with the pinned beta.10 fixture required. Type checking, build and package verification passed. The same 18 JavaScript files passed **104 installed checks** covering code folding (4), effort (3), telemetry (11), suggestion drafts (8), periodic models (8), sidebar motion (8), browser and sidebar resources (6), companions (8) and wallpaper (48). Four additional checks verified native Add Plugin and cold restart, all 30 archive files and unchanged profile configuration.

The v0.0.20 follow-up adds bounded source reviews and regressions for workbench code folding, usage, context water, effort, periodic models and ghost suggestions. [Current integration record](verification.md) distinguishes this build from published v0.0.19 evidence. For serialized acceptance on one hidden Host, set `PRISM_BROWSER_TEST_HOME` and `PRISM_BROWSER_OUTPUT` to separate paths under `.artifacts`, then run `node tests/native-browser-isolated.mjs --port-followup`. It compares all installed JavaScript bytes before boot, uses headless Chromium, blocks user prompt submission and restores the exact profile patch. The child receipts record controlled signals separately from real native actions. Source evidence alone is not installed acceptance; **completeParity:false**.


The v0.0.19 full check passes **173 files / 2,103 tests**, typecheck, build and package verification. The same 18 JavaScript files pass **88 installed checks**: motion/input/menu 13, enhancer/focus/runtime 9, native browser/sidebar 6, real local streaming 4, mascot 8 and wallpaper 48. [Installed receipt](upstream-evidence/native-v0.0.19.json) records exact hashes and fixture limits. Native resources, the pale sidebar, white chat and existing coverage-based motion policy remain owned by their current controllers.

Six new reviews cover eight pinned upstream files in continuous hashed line segments: [motion](upstream-evidence/motion-engine-runtime-review.json), [focus/theme](upstream-evidence/focus-theme-runtime-review.json), [caret](upstream-evidence/caret-runtime-review.json), [stream](upstream-evidence/stream-runtime-review.json), [icons/model glyphs](upstream-evidence/animated-icons-runtime-review.json) and [context menu](upstream-evidence/context-menu-runtime-review.json). Complete review is distinct from complete port: every segment retains its native mapping and differences. Exact sidebar FLIP, several caret caches/bridges and stream/icon heuristics remain partial. **completeParity:false**.

English · [简体中文](development.zh.md)

The v0.0.18 [peer source review](peer-source-review.md) records independent
code inspection and report corrections. The reports are research leads; compare
actual source and native contracts before adopting their implementation tasks.

Published **v0.0.17** passed **157 test files / 1,656 tests** and **92 installed
functional checks**, including the completed 48-check wallpaper run. Add Plugin
and cold restart passed four further checks. The final
[installation receipt](upstream-evidence/native-v0.0.17.json) records the exact
18 JavaScript hashes and bounded suite scopes. Later source changes require their
own verification and do not replace these published results.

The **v0.0.18 product is frozen**. The full check passed **166 test files / 1,905 tests**, including the completed reading and seasonal-input corrections; typecheck and build passed, followed by an independent `verify` pass. **The same 18 JavaScript files passed 109 installed functional checks: settings 11, controls 8, battery policy 3, native browser/sidebar 6, performance 10, mascot 8, wallpaper 49 and reading 14. Native Add Plugin and cold restart passed four further checks, comparing all 30 archive files and preserving profile configuration.** [Current-build receipt](upstream-evidence/native-v0.0.18.json) and [archive receipt](upstream-evidence/release-v0.0.18.json) record exact bytes and fixture limits. Published receipts above retain their own build and scope.

Retained lifecycle behavior, completed source changes and focused evidence include:

- [Gallery lifecycle](upstream-evidence/thumbnail-lifecycle-review.json): four slots cover request and decode, with the existing eight-second deadline. Offscreen exits and unmount release source/listener/timer ownership; late decode and obsolete registrations cannot finish a newer attempt. Actual resized thumbnails, cache bounds and immediate browser/GPU memory reclamation are separate questions.
- [Seasonal lifetime](upstream-evidence/seasonal-next-review.json): unavailable composers detach and retire main/shed frames plus size/visibility subscriptions. The next visible composer reuses the same renderer/canvas; callbacks from a retired attachment cannot resize or wake it. Existing date, cadence and visibility policy remain in force.
- [Seasonal input and IME](upstream-evidence/seasonal-next-review.json): real edits include equal-length replacements, insert/delete/history actions and IME commits, including an empty commit that clears text. Unchanged generic notifications and the unchanged final input within 40ms of an admitted commit do not repeat shedding; a new actual edit remains immediately eligible. Harness retains editor input/composition ownership.
- [Settings cache and cleanup](upstream-evidence/settings-scan-review.json): cache labels, focus destinations and grouped row keys from the mounted All-tab tree. Ordinary settings edits, queries and filters reuse metadata; relevant structural/identity/label or locale changes refresh it. Tab/locale changes and unmount release the scoped observer, row markers and highlight timer. Native slots and revision-aware configuration writes remain unchanged.
- [Theme language aliases](upstream-evidence/i18n-core-review.json): `resolvePrismLocale` supports underscores, encoding/modifier suffixes, language names, Macau/Traditional Chinese, `jp`, `kr` and Cantonese aliases. Existing consumers use the resolver directly; dictionaries, explicit/auto priority, English fallback and Harness UI localization ownership are preserved.

To reproduce the focused client coverage without a build or native Host, run:

```sh
node scripts/test.mjs tests/wallpaper-thumbnail-pool.client.spec.ts tests/seasonal-next-parity.client.spec.ts tests/settings-scan-lifecycle.client.spec.tsx tests/i18n-upstream-parity.spec.ts
```

The i18n oracle uses the pinned beta.10 fixture; set
`PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE=1` to require it. Without the optional
fixture, oracle tests explicitly skip while native alias assertions still run.
These tests establish lifecycle and normalization behavior, not installed
decoding, memory use or a hardware performance result.

The [peer follow-up](peer-source-followup-20261212.md) supplies five bounded
topics over four peer files and 34 hashed comparison ranges (13 peer, 21 native).
Its keyboard ownership finding is implemented in the completed
[reading follow-up](upstream-evidence/reading-runtime-review.json): Alt+ArrowUp/Down
uses the originating active transcript. An unmodified primary click on ordinary prose also
admits body/native-scrollport key events without moving focus or adding `tabindex`.
Native editors, controls, dialogs, resource panes and consumed/composition events
retain ownership. Unrelated focus or invalid route/context retires that context;
hidden/inactive turns are skipped. Middle-button hold/cruise respects nested readers
and cancels when its target or conversation becomes invalid.
Keep this theme work separate from IPv6/TUN
compatibility. Source review and installed results remain distinct.

The seven runtime reviews and their remaining limits are listed in
[adaptation status](adaptation.md). `completeParity:false` remains; exact upstream
sidebar chat/composer FLIP remains `partial` under native layout ownership.

## Requirements

Use Node.js 24+ and pnpm 11.7.0. The v0.0.31 retest targets an installed Harness `0.3.0-rc.2`. Earlier integration checks used `0.2.2-rc.5`. There is no need to clone Harness or replace its CLI.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run pack:plugin
```

`check` validates the core settings, schema, release, layout and Chat policy types, runs the plugin tests, builds both entries and sixteen deferred chunks, and checks package registrations and documentation links. Browser adapters are compiled by esbuild and verified with the installed-host acceptance below. The generated `lib/` and `.tgz` files remain ignored by Git.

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
verifies every installed JavaScript file against the current build, then checks
late/class-changed animations, actual CSS pause/resume, performance-mode coverage
exemptions, real editor input, disable cleanup and unavailable quota controls.
The blur and coverage signals are synthetic; this does not measure OS desktop focus or frame
rate. The runner blocks model submissions and keeps authentication URLs out of
its output. The runner restores the settings it changes. Use a stopped profile
with the synthetic loopback provider on port 5192.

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

The translation runner also delays one new-revision response and verifies that
the old readable overlay remains mounted until replacement, with the same native
text/icon nodes and one new request. `node tests/native-browser-isolated.mjs
--next-version` reuses one background Host for server-enforced HTML isolation,
native context-vial uniforms, browser/sidebar controls and damaged-config refusal.
It uses `PRISM_BROWSER_TEST_HOME`/`PRISM_BROWSER_OUTPUT`. The corruption check runs
last, modifies only this owned synthetic profile and restores its exact bytes
before the Host stops. The wallpaper runner additionally exercises real WebM
pause/resume through native performance settings and a synthetic NotAllowedError
followed by a trusted keyboard retry. All browser windows remain headless.

Seasonal acceptance fixes the browser's date inside the original official
holiday window, leaving animation time and the Host clock unchanged. It also
checks painted pet canvases after window blur and intercepts only the isolated
model-catalog response to test browsing a second provider without a selection.
The actual renderer's source and original algorithms are recorded in
[seasonal source](seasonal-source.md). Run `node tests/dom-observation.browser.mjs` to check trusted Chromium content-visibility and beforematch delivery. The installed wallpaper runner with `--shared-size` checks snow paint timing during trusted wheel input and recovery afterwards.

The installed wallpaper runner verifies adaptive tint and brand resonance as
separate persisted settings. It checks all five upstream brand tokens through the
CSS cascade, native settings reset, the floating HUD and reload; disabling
brand resonance leaves the adaptive spectrum active. The focus/balanced/airy
selector projects the exact `OPTICAL_PRESETS` values used by the beta.10 runtime
command. It writes opacity, blur and dimming together through native persistence,
then checks rendered opacity, reload and the 390px control. A manual slider edit
clears the selected state. This table is distinct from `recipe-store.mjs`
`PRESET_PROFILES`; the reading veil is computed by the zonal solver.

The runner starts the actual Host with a BOM-prefixed beta.10 V2 fixture. It
checks one-time light-to-dark migration and then selects a previously inactive
local artwork from the native gallery to restore its imported recipe and
framing. Config projection only maps stored identities; media reads and
validation still go through the native protected thumbnail and selection paths.
The unit config suite additionally compares migration results against the pinned
upstream `sanitizeStoredConfig` oracle, including the origin slot's builtin
fallback, and compares the light preset with upstream `applySlotPatchObject`.

Run `node tests/native-wallpaper.mjs --inactive-slot` with the same isolated
profile to exercise a separate V2 fixture. The Host keeps its saved dark
artwork active and recovers a distinct local light-slot artwork whose legacy
favorite has no recent entry. The runner selects it in Favorites and checks the
decoded image, optics, framing and persistence after reload. It then edits
`slots.light` through the authenticated Host with a current revision, checks
destination recipe restoration and synchronized reset, reloads, and selects the edited
artwork from the gallery. The active wallpaper and the Harness theme preference
stay in place during the inactive edit. Config tests also cover the legacy
scoped clear and the native clear action.

The same run verifies `set-config` artwork patches through the authenticated
Host endpoint. Read `get-config` and send its revision as `expectedRevision`
with `mediaRecipes` or `mediaPresets`. Entry objects merge supported fields
into the existing recipe or framing, and a null entry deletes it. The runner
updates an inactive builtin via its beta.10 alias, selects the artwork in the
native gallery, then verifies that deletion survives reselection.

`mascotResonance` remains stored and toggles its original rim attribute for
configuration compatibility, but pinned beta.10 has no active rendering consumer
for that attribute.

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
`pnpm run test:browser:telemetry-rate` uses explicit synthetic assistant timing in
the same native telemetry UI to check sustained rates, short-burst suppression, and
preservation of TTFT/token totals. Focused unit cases compare the native event
projection with the pinned beta.10 classifier, including compact stream timestamps,
tool-only windows, started retries and provider/model MAD profiles. The installed
queue acceptance exercises real local synthetic-message events through the same
classifier; only its localhost:5192 fixture submits model requests.
`pnpm run test:native:telemetry:isolated` starts an isolated Harness web Host on
5193, checks every installed JavaScript file against the build, and exercises real
native telemetry preference, settled event-window sample availability, subscription
off/on lifecycle, projections and narrow-layout controls in the stopped synthetic
browser profile. It blocks all model submissions.

The task-usage adapter maps Harness's settled `tokenUsage` and `subagentCatalog`
projections to Pulse's recursive task-summary behavior. Focused tests distinguish
ordinary forks, measured-zero children and missing/external catalog entries; check
nested coverage, duplicate Session rows, safe integer totals and overflow; and verify
the partial-coverage UI across all nine locales. Run
`pnpm exec vitest run tests/native-task-usage.client.spec.ts tests/telemetry-cards.client.spec.tsx tests/usage-history.client.spec.ts tests/i18n.client.spec.ts`.
Session creation and settlement remain Harness-owned; these tests do not synthesize
a native child tree or claim foreign trajectory-store parity.

`pnpm run test:native:services` creates real local PNG/WebM fixtures outside
the checkout and verifies wallpaper placement, media controls, reload/re-enable,
peer-window configuration and Lexical prediction acceptance. Only prediction
output is intercepted. `pnpm run test:native:scroll` checks actual smooth/instant
tail navigation, wheel interruption, native follow ownership and Studio focus
return. Run these settings-mutating suites **sequentially per profile**; independent
profiles may run in parallel. Their changes are confined to the synthetic profile.

`pnpm run test:native:wallpaper` owns **5195**, with `PRISM_WALLPAPER_TEST_HOME`
pointing to that stopped synthetic profile under `.artifacts/`. Every installed
JavaScript file must match the current build. It checks real procedural and local
PNG selection, authenticated byte ranges, queued thumbnails, favorites, a delayed
remove response followed by another edit and Undo, the retained nine-language
floating HUD, actual optics/peek/power, peer-window updates, reload and 390px
geometry. Painted static Mica textures, original WebGL blur with complete texture
release, home plaque, admire and shared ambient/video samples have installed
acceptance. A real generated WebM verifies the 360ms native circular theme reveal,
pause/resume with the same video element and the reduced-motion bypass. The
runner blocks model submissions, restores the wallpaper file after stopping its
Host and keeps media outside the checkout. Run sequentially with every other
5195 suite. For `scene.png` the Host discovers `scene.fg.png` and `scene.depth.png` in the same directory. Each validated companion is capped at 8 MiB. The runner checks preference for explicit foreground, fallback to a real 16-bit depth PNG, automatic foreground extraction, authenticated byte ranges, HUD toggling and release on chat navigation. The foreground is confined to the part of the native plaque outside the composer. Daylight Blinds exercises real image/depth texture upload, painted WebGL output, a visible procedural fallback and backing-buffer release on source change. Select **Compare original** in the HUD’s advanced controls with a local still selected. The curtain uses the same source, has a 10–90% range, supports arrow keys and Home/End, and closes with Escape. The installer test moves the curtain and compares screenshot pixels inside and outside the conversation pane. Real pointer motion checks stage displacement. Hold **Alt+Shift+P** to peek outside the native editor, then release a key to exit. The runner verifies editor protection and removal of the parallax transform during peek and reduced motion. The installed run also confirms generated beta.10 styles on the native stage/media DOM and its 390px plaque compatibility rule. This accepts the named gallery/HUD/reveal behavior; the complete
24-file upstream optical pipeline and Wallpaper Engine transport retain separate
limits in [the channel audit](upstream-channels.md).

The wallpaper runner also exercises curator reset across two artworks. Its read-only
telemetry follows the active recipe customization flag and the measured optical
APCA contrast. A delayed real video response verifies the bounded first-frame
wait and 350ms opacity reveal. The native exposure slider accepts 95% and
retains that value after reload. It
applies the active artwork's recommendation and removes its customization.
Reselecting the other artwork restores its saved stage and swatch. Individual
exposure and blur resets retain the rest of the framing. A full preset reset
removes the selected artwork's recipe and framing. The runner also verifies
that selecting a different artwork restores fit and dimming and keeps the
existing conversation opacity. Add `--shared-size` to verify that wallpaper,
snow and the composer rim share a ResizeObserver. The test checks snow drawing
at 390px after releasing the wallpaper target and viewport observation cleanup
when the home panel detaches on chat navigation. It also verifies the coverage-
based mist/dust canvas paints from the native ridge at 390px and releases after
its particles fade. **Pause wallpaper on Light switch** is opt-in. An explicit
Light selection pauses the
wallpaper after the native preference commits. The six-second Restore action
requires the wallpaper revision from that pause. The wallpaper activity control persists static, ambient and reactive modes. Existing settings default to reactive. Static pauses pointer displacement and ambient video light. The installed WebM test checks that switching modes keeps the same decoder.

Open the Steam filter in the native wallpaper gallery to connect a local Workshop
folder and scan installed Wallpaper Engine items. Windows discovery reads the Steam
registry and VDF library metadata. The user selects and connects a folder before any
catalog scan. Items with validated video or a static cover appear in the gallery.
Applied media joins the local recents. Disconnect clears the catalog and closes its
preview routes. The installed fixture uses generated WebM and PNG files to check
scoped ranges, favorites, playback, 390px layout and disconnect.

On Windows x64, an optional local bridge plays Workshop scenes with a validated
cover and scene entry. With the pinned beta.10 fixture and a .NET 8 SDK available,
run `node scripts/build-wallpaper-scene-bridge.mjs wallpaper-scene-bridge`.
`PRISM_WGC_DOTNET` can point to an isolated SDK executable. Set
`PRISM_WALLPAPER_ENGINE` to the absolute path of the trusted Wallpaper Engine
executable, `PRISM_WALLPAPER_SCENE_BRIDGE` to the built executable and
`PRISM_WALLPAPER_SCENE_BRIDGE_SHA256` to its digest from the build receipt
before starting Harness. Restart the host after changing those variables.
Select the scene from the authorized Workshop gallery. The saved selection is
revalidated on cold restart and receives a fresh stream credential. The cover is available
when the bridge is unconfigured or playback fails. The gallery exposes the selected
scene’s switches, sliders, choices, colors and text when the project declares
those properties. Apply targets the named preview and saves the values per scene.
Switching between live scenes reuses the active bridge and Worker canvas.
Set `PRISM_WALLPAPER_FFMPEG` to an absolute FFmpeg executable path to enable
recording. The gallery records a 15-second 60 fps H.264 video under the active
Harness profile and selects it as a local wallpaper. Selecting another artwork
during capture cancels the recording and removes its partial file. The cache
validates the completed MP4 and keys it by the effective scene properties,
duration and file metadata within the authorized Workshop item. A scene that
changes during capture cannot overwrite the current wallpaper with that result.
Use **Use existing recording** in **Scene properties** to apply a matching cached
video, including on a machine without capture executables. The Host supports a
24-character recording hash for explicit selection from the profile cache.
On Windows, the configured FFmpeg can record a named Wallpaper Engine preview
when the live companion is unavailable or its recording fails. The Host uses
the selected scene's saved properties and mutes the temporary preview.
The native gallery keeps a recording associated with its authorized Workshop
scene. The recording plays after restart. Use **Switch back to live scene** in
**Scene properties** to start the companion. The active recording stays selected
if startup fails. Both modes share the scene’s saved optical recipe and framing.
Each live preview has an ownership record under the Harness profile. On the
next live-scene start, the Host reclaims records for exited owners whose engine
matches the configured executable. Graceful close removes the corresponding
record after the close command succeeds.
The bridge is built and
installed separately from the plugin archive.

Verify the Host and bridge lifecycle with the scene bake, bridge and ledger
specs in `tests/`. The ledger suite exercises an exited Node process and
uses a fixture for the Wallpaper Engine close command.
The separate interactive test opens and closes visible Wallpaper Engine
previews. Set `PRISM_ALLOW_VISIBLE_SCENE_TEST=1` before running
`node tests/native-wallpaper-live-scene.mjs <new-output-directory-name>` with
the isolated profile and executables under `.artifacts`. It occupies 5195,
requires an isolated Wallpaper Engine copy containing its Deep Space sample,
and checks the actual Worker, Mica, reduced motion, bridge teardown and cold restart. Run it
sequentially with the other 5195 tests.

The media suite also injects a failed local video response and a repeated video
failure. It checks one retry and a procedural background without a saved edit.
A blocked image stream recovers through the bounded Host Blob read. The Host
checks the requested artwork against the active selection. A second video starts
with black frames and then releases color, exercising the bounded curator
resampling and the same native decoder.

Run `node scripts/audit-upstream-inventory.mjs > .artifacts/upstream-beta10-file-inventory.json`
to list the pinned Git tree, channel references, matching native paths and evidence.
The inventory includes source, assets, tests, documentation and tooling.

Use `node tests/native-browser-isolated.mjs --ripple-workers` with the same
isolated browser profile to test the retained OffscreenCanvas renderer. The
runner records first frames for home glow, the glyph field and conversation
glow. It verifies fallback when Blob Worker construction is blocked and
worker and URL cleanup on disable.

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


`pnpm run test:native:browser:isolated` owns **5193**. Set
`PRISM_BROWSER_TEST_HOME` to a stopped synthetic Chinese-language profile under
`.artifacts/` with seeded RC8 chats, native browser enabled and only the loopback
5192 provider. It byte-checks all installed JavaScript, blocks model prompts,
starts/stops the native Host, runs the local website/internal/external-link and
390px suite, and restores the profile patch. Set `PRISM_BROWSER_OUTPUT` for evidence.

Use the same stopped synthetic profile with
`node tests/native-browser-isolated.mjs --effort-settings` to check the slider's
retained nine-language settings. Trusted Shift+F10 and a stationary 500ms pointer
press open the panel. The run verifies selected-control identity and focus, real
clipboard diagnostics, Escape returning to the slider while retaining the native
model menu, reset/reload and 390px bounds. It grants clipboard access only to the
loopback test origin, blocks prompts and restores Prism settings. Unit tests cover
all nine dictionaries; installed acceptance uses the Chinese dictionary.

`pnpm run test:native:mascot` owns **5195** with `PRISM_MASCOT_TEST_HOME` under
`.artifacts/`. The original eight installed checks cover the same actors/canvases through
chat navigation, painted winter layers, lazy Star Tavern/Codex chunks, trusted
keyboard XP, persisted roster/Bond, 390px and disable cleanup. It fixes only the
browser calendar date, leaves animation and Host clocks real, blocks model prompts
and restores settings/Bond. `PRISM_MASCOT_OUTPUT` selects the output. The runner
checks both painted cross-anchor phases after the native new-session route
replaces its composer, retention of the same actors/canvases and cleanup of the
temporary viewport overlay. It also records when ordinary chat navigation
reuses its composer. Focused tests cover navigation gaps, stale viewport
geometry, rapid redirects, missing targets, hidden/reduced-motion state and
teardown.

Run `pnpm run test:native:mascot-queue:isolated` with a dedicated synthetic
browser profile. The test holds tool-free loopback responses on 5192 and uses the
real Harness queue on 5193. It verifies rise/landing keyframes, expansion,
collapse, reduced motion at 390px, native deletion and continuity of the existing
stage/canvases. It also checks that settled native event-window samples reach the
short-burst guard without retaining transcript text or tool arguments. It then
changes models through the native chooser and checks the whale's Bond discovery.
The preference suite blocks prompts; only this queue fixture sends its two
explicit requests to localhost:5192. It restores settings and releases both ports.

## Release

`pnpm run test:browser:pets` measures the painted feet of all four main and three
miniature companions at 100/125/150/200% device scale and desktop/390px widths,
including resting poses, original stacking, toss and landing. Screenshots and
coordinate evidence stay in `.artifacts/companion-baseline`.

Align the version in `package.json`, `src/theme/shared/prism-release.ts` and locale descriptions. Run `pnpm run pack:plugin` and verify the archive manifest, version and Harness engine range.

Read the version from `package.json` and publish `dsh-obsidian-prism-<version>.tgz` with `SHA256SUMS.txt`. Verify the exact public download URL and preserve existing release tags and assets.

Additional acceptance: `test:native:runtime` exercises original enhancement/restore/conflict, focus, context safeguards and editable clean-restart briefs without model requests; `test:native:power` uses deterministic battery signals; `test:native:custom-css` checks actual styling, hot reload and conflicts. `test:native:desktop-attachments` enables strict input focus and performs eight real Explorer OLE drops plus route/restart reference-draft recovery in an isolated Windows desktop profile. Never share its profile with the daily application.

The shared DOM adapter now exposes a monotonic busy lease for structural draft/session changes and reads modern or legacy resize boxes without measuring layout. Run `node tests/dom-observation.browser.mjs` for trusted visibility events, native scheduler cancellation and scoped cold-translation checks. Run the installed synthetic live decoder with `pnpm run test:native:browser:isolated --live-dna`; set `PRISM_LIVE_DNA_FFMPEG` to an existing FFmpeg executable when needed. This fixture produces black/green/blue H.264 fields on loopback and checks real WebCodecs Worker recovery and hot switching. It also runs the six native sidebar/browser checks. It does not exercise Wallpaper Engine/WGC capture.

## v0.0.16 motion visibility acceptance

Pointer exit, blur and idle no longer suspend ambient motion. A lazy hidden, read-only Win32 helper measures the union of clipped opaque windows above one unambiguous native owner; coverage at or above 80% suspends motion. Unknown owner/platform measurements do not infer coverage from focus. Real hidden/minimized and reduced-motion preferences still apply. Shaped/transparent windows and Chromium compositor scheduling are not exact pixel-occlusion guarantees.

Run `node tests/window-visibility.win32.mjs` for owned nonactivating offscreen windows at 79%/80%/resume with unchanged foreground. Installed wallpaper acceptance exercises continuous snow and same-canvas pause/resume with controlled OS sample replies. Host-perf acceptance checks continued CSS under blur and coverage-based suspension with active-input exemptions. Use serial background isolated Hosts; only the queue suite admits its named localhost:5192 prompts.

The v0.0.19 foundation acceptance reuses one hidden Host sequentially for motion, native runtime, browser and real local streaming. Set `PRISM_BROWSER_TEST_HOME`/`PRISM_BROWSER_OUTPUT`, then run `pnpm run test:native:browser:isolated --foundation-review`. Only two marked user submissions are admitted to localhost:5192; native background requests are counted separately. Other user prompts are blocked. Set `PRISM_FOUNDATION_STREAM_ONLY=1` to rerun only streaming. Profiles/output must remain under `.artifacts`; the everyday application is never launched.
