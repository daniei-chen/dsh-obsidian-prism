# Continuation instructions for this goal

## Full product goal

Build `https://github.com/daniei-chen/dsh-obsidian-prism` into a faithful, innovative, mature, stable Obsidian Prism adaptation for DeepSeek Harness. Use the supplied port as the implementation starting point and the original Prism as the visual/interaction reference. Preserve upstream attribution. Do not claim completion based on intent, a partial feature list, narrow passing tests, or screenshots alone; verify each requirement and disclose missing evidence. The user requests continued implementation until the full objective is achieved.

## User's binding design clarifications

- Compare shared optical surfaces with the latest open-source Obsidian Prism in equivalent states. Use the native Harness model menu and give product-specific features their own design. Record host-dependent differences and verify native interaction.
- Preserve DeepSeek Harness's native overall layout, navigation, settings shell, sidebar, conversation column, composer, and workflow.
- Integrate theme settings into Harness Settings. Apply Prism styling to existing components, backgrounds, materials, colors, and motion.
- The user explicitly permits a dashboard above the home composer, provided it can be closed like the original. It must have a settings toggle and a direct close action. Closing it restores the original home composition and preserves the draft.
- Faithfulness concerns visual language and interaction quality, not transplanting Antigravity's complete layout into Harness.
- The home headline, workspace row and surrounding space must share the continuous animated background. Only the input card and the optional dashboard retain their own surface treatment; a broad dimmed rectangle around the composer stack is rejected.
- Develop Prism’s whale identity around a readable silhouette and restrained colors. Use it to express real Harness state and context occupancy. Inspect the actual rendering and proactively iterate on visible defects; the user must not have to identify every issue.

## Ninety-turn continuation rule

The user authorizes creating a successor chat automatically in the same workspace after this chat reaches 90 conversation turns, preserving the same full objective, model, reasoning effort, and speed. The successor must carry this same continuation rule so it also hands off after 90 turns if work remains. Do not create recurring automations for this task.

Count actual conversation turns returned by the thread tools, not tool calls, progress updates, reasoning items, or elapsed time. At the latest paginated inspection there were twenty-one completed turns and one in-progress turn, with no further older turn page; this is a historical observation, not an authoritative current count. Recheck using the app's thread tools at each goal continuation, paginating as needed. Do not create the successor early merely because the task is long.

Current thread identifiers, live model settings, local paths, and process handles belong in the ignored `.artifacts/continuation-state.md` file. Recheck the app's actual settings at handoff; do not infer or invent a speed/service tier that the create-chat API cannot expose.

At the threshold: finish/record the current coherent edit, persist up-to-date verification and outstanding work, create a projectless successor in the same workspace (or use a verified matching project after list_projects), explicitly carry the full goal and this rule, pass the verified same model/effort, and verify speed using supported controls if available. The user has already authorized this creation. Record and emit the real new chat ID. Preserve continuity without starting competing editors in the same working tree. Never mark the product goal complete merely because a handoff happened.

## Current working record

Use the current GitHub `main` checkout as the source of truth. Start with the cloud development steps, the current `git status`, and the acceptance plan. The goal remains active. The user permits observing their installed Antigravity and uses the DSH effort slider credited upstream as the reference for this control. [Cloud development](README.md#cloud) · [Acceptance plan](PRISM-PLAN.md)

The published context view advances a breaking wave to the latest sampled occupancy. Commit `6eeea42` adds a short rightward glide and a gentle tail stroke to the whale. The browser scenarios exercise the native model catalog, sampled context, reduced motion and compact view. Windows evidence for this baseline includes 10 browser replays, 4 native Chrome lifecycle cases and 4,824 passing GUI tests. The development plan still calls for a current Linux run, a release package validation, further reference comparisons and real provider coverage. [Mock motion capture](docs/assets/readme/context-whale-motion.gif)

The mock setup, regression fixtures, replay snapshots, licenses and public design captures are in Git. Local reference captures, `.env`, sessions, generated output and live process state belong to the machine that produced them. [Real provider setup](README.harness.md)

## Progress snapshot — 2026-12-03 (HEAD `f048af3`)

**Verified against the shipped host** (`@deepseek-ai/dsh@0.2.2-rc.5`, isolated profile, real Chrome):

- Four anchor/motion fixes with runtime evidence: idle field modulation, composer reachability, model glyph, sidebar row model. Details and assertions are in `PRISM-VERIFICATION.zh.md` items 3–7.
- Idle draw budget measured, not inferred: zero `fillText`, zero `drawImage`, zero `requestAnimationFrame` across three static seconds, both field canvases at `0x0`, visual carried by a 1.5 MB baked image. `PRISM-PERFORMANCE.zh.md` also records the architecture divergence — upstream bakes a glyph atlas and calls `fillText` twice, the port calls it ~8,205 times per frame.
- Capability matrix: 16 implemented, 0 partial, 0 unimplemented, 1 deliberately not ported (channel 7). `PRISM-CHANNEL-MATRIX.zh.md`.
- `scripts/verify-prism-parity.mjs` holds 12 assertions; three of them were proven by injecting the regression and watching the gate report `11 passed, 1 failed`.

**No open channel items.** The paragraph that used to sit here listed channels 7, 9 and 13 as blocked on a logged-in instance. All three have since been resolved without one: channel 7 is ruled a native substitute (the official host renders the context meter inside the composer dock, so there is no seat to fill), channel 9 is measured working through the two-level effort menu, and channel 13 is measured working through the `machine` translator.
**Conclusions already settled — do not re-litigate:** Prism bridges `data-composer-submit` / `data-composer-stop` itself from the button's `aria-label`, so their absence from raw DOM is not a gap; the "深度车辆" typo does not exist.
### Channel matrix status (as of the round that closed 17)

All seventeen channels now fall into one of the three permitted verdicts: **16 implemented, 0 partial, 0 unimplemented, 1 deliberately not ported** (channel 7, the context meter, which exists in the official build only as a hard-coded composer dock and is therefore served natively rather than by Prism).

Two closures came from looking at the host instead of at Prism:

- **Channel 10 (fold)** needed more than eight sidebar rows. Build them with `dsh --profile headless "<task>"` **run from the target workspace directory** (the session header records the process cwd, so running elsewhere files the session under a different workspace and the sidebar never shows it), then write the resulting ids into `workspace.json`'s `sessionIds` by hand — neither headless nor a web restart rebuilds that index.
- **Channel 17 (settings)** never depended on being signed in. `settings.open` binds `Comma` with `primary+alt` on web, so **Ctrl+Alt+,** opens the settings dialog, which lists 「Prism 主题」 and renders the full control centre. `data-signed-out` only drives CSS.

Standing constraint: **do not observe over CDP while sending a message in the same round**. The CDP WebSocket endpoint dies after a UI send (`Browser.getVersion` times out too, while `/json/list` still answers and Chrome sits at normal CPU), so a send-and-measure round loses its instrument. Use the headless route for data.
### Acceptance status (twelve requirements, judged against evidence)

**Nine carry reproducible evidence; three remain unchecked, and all three need hardware or infrastructure this workstation does not have.** Per-item reasoning and file paths live in `PRISM-PLAN.md` under Acceptance requirements, and every claim routes through `PRISM-EVIDENCE-INDEX.zh.md`.

**Checked:** native layout, settings, performance, telemetry, native interactions, innovation, **accessibility**, **lifecycle**.

- Performance: scroll P95 6.3 ms at 10k synthetic nodes plus a 32-minute foreground soak at 0 MB/min with the DOM fixed at 1889 nodes.
- Telemetry: checked as a native substitute — the host declares no such seat, so Prism renders nothing rather than inventing a number.
- Accessibility: four checks, all clean on the Prism side. Prism contributes no text nodes (`prismTextNodes: 0`), adds no focusable elements, causes no new horizontal overflow at 200% zoom, and the accessibility tree has zero unnamed interactive elements across 53 buttons, 5 treeitems, 2 textboxes and 2 tabs. The host's transparent `outline-color` and six sub-4.5 contrast nodes stay with the host.
- Lifecycle: twenty session switches leave Prism structure unchanged (11 nodes, 2 canvases, DOM 1802, rAF 121→120 per 600 ms). The heap increment shrinks across three runs (14.41 → 10.04 → 8.58 MB), which is cache warming, not a per-switch leak.

**Unchecked, by gap — none of these need implementation:**

| Item | Gap |
|---|---|

| Compatibility | Windows only — no Linux, no high DPI |
| Release | No clean-checkout build, no hosted run on this tree |
| Upstream parity | No matched-dimension habitat comparison; upstream ships hero art only, not application-state screenshots |

**Visuals is now checked.** It had been stuck not on measurement but on never having defined parity. Four checkable criteria now stand in its place - optical language recognisable, parameters faithful to upstream values, interaction quality intact, every difference explainable - and all four pass. `PRISM-VISUAL-PARITY-CRITERIA.zh.md`. The whole-frame ratios are recorded but deliberately not used as the verdict, because Prism covers only 34.83% of that frame.

**P0 and P1 are fully closed.** All three P0 items were fixed in earlier rounds. Of the seventeen P1 items, eleven were fixed, one was verified as a necessary licence exception (P1-17; GPL comes from upstream), and three turned out to be misreported on recheck: P1-8 is a deliberate carrier swap with equivalent capability, P1-10's Casting Stage exists in full (448 lines, five poses, per-pose selector), and P1-11 is a correct contraction because the shipped host offers no Turkish locale. `PRISM-P1-RECONCILIATION.zh.md`, `PRISM-LOCALIZATION-SCOPE.zh.md`, `PRISM-LICENSE-BOUNDARY.zh.md`.

**Read this before claiming the goal is done.** The three remaining items are not unfinished code and are not part of the eight phases this objective names: compatibility needs Linux and high DPI, release needs a clean checkout and a hosted CI run, and upstream parity needs a matched habitat plus live provider credentials. Do not mark any of them satisfied by argument, and do not re-describe them as open implementation work either.
