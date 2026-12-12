# Pinned upstream source segment inventory

The [machine record](upstream-segment-audit.json) inventories all **750 tracked paths** at Obsidian Prism commit `6a8919dd41ee5db907692d79cbf7094f18787456`, tree `3fcceaed1818a91e3d1cfd575fd1f1d62522fa45`. It includes source, assets, tests, documentation and tooling. Inventory SHA-256: `36ca72b656d2345e01837fa1423d2d836b41d2894baab3b43e5ab4c500bfcf6f`.

| Measure | Count |
| --- | ---: |
| Tracked bytes | 38928443 |
| Text / binary files | 741 / 9 |
| Text lines | 542477 |
| Files with every line explicitly reviewed | 61 |
| Files with partially reviewed lines | 12 |
| Unreviewed files | 677 |
| Imported reviewed segments | 597 |
| Reviewed / unreviewed text lines | 27939 / 514538 |

**Review coverage describes existing source evidence. It does not establish that a file is fully ported.** `completeParity` remains `false`. The existing [channel ledger](upstream-channels.json), matching filenames, native module names, whole-file hashes and installed acceptance alone do not grant reviewed status. No state from that ledger is imported or changed.

`src/security/net-guard.mjs` remains **unreviewed** and outside the current theme work; no network port is claimed. Counts describe audited source ranges only and make no native acceptance claim. The remaining executable theme ranges still require explicit evidence; this inventory does not declare them all audited. Binary assets, including the two wallpaper assets with separate byte-match evidence, remain unreviewed under this line-segment review policy.

## Reproduce and verify

Run from this repository with Node.js 24+ and the pinned Git object database available at `.artifacts/upstream-prism-audit`:

```sh
node scripts/audit-upstream-segments.mjs --write
node scripts/audit-upstream-segments.mjs --check
node scripts/test.mjs tests/upstream-segment-audit.spec.ts
```

The default command computes a short summary without writing. `--write` regenerates only these two audit documents. `--check` recomputes the inventory and compares both canonical documents, exits nonzero for stale output or invalid evidence, and prints only a short result. Use `--fixture <path>` for another Git checkout containing the same pinned commit. The checkout's HEAD and working files are not inputs. Nothing is fetched and no upstream code is executed. Missing objects or evidence fail explicitly. No timestamps, absolute paths or local HEAD values enter the outputs.

## Record and coverage rules

Each path records Git mode/object ID, byte length, byte-exact SHA-256, `kind`, `lines` and `reviewState`. Git blobs are read in one binary-safe batch and verified against their Git object IDs. Paths appear once in deterministic ordinal order; the inventory digest hashes each row's path, mode, object, SHA-256, bytes, kind and line count separated by NULs, with LF between rows and no final LF. Binary line counts use `-` in that digest.

Text means strict valid UTF-8 with no ASCII control characters other than TAB, LF, FF and CR. A UTF-8 BOM is preserved. Empty text has zero lines; otherwise count LF-delimited lines, omitting only the empty token after a final LF. CR bytes are preserved. Binary files have `lines: null` and no source-line segments. Empty files remain unreviewed and have no invented line range.

Every nonempty text file is partitioned into inclusive, one-based, nonoverlapping segments covering lines 1 through `lines` exactly once. Gaps around explicit reviews become `unreviewed` segments. Reviewed segments carry a SHA-256 of the selected original lines joined with LF, without an added final LF by default. Seasonal-next evidence explicitly includes the original final LF where present; those imported ranges record `hashMode: source-bytes`. Conventions are selected from the explicit schema, never inferred by trying hashes. Their `evidence` ID and RFC 6901 `pointer` identify the exact existing segment. An optional `sourcePointer` identifies its separate whole-file identity. `sourceStatus`, when present, preserves the evidence's wording, including partial, native-owned and no-active-consumer; it is independent of review state. A missing source status stays absent.

Only the 29 documents below may supply segments. Before import, every candidate's pinned commit, whole-file SHA-256, declared bytes where present, line count, ordered disjoint ranges, segment SHA-256 and mapping are checked. Declared native paths must exist. Seasonal source findings also qualify without inventing a per-range native mapping or status. This also validates candidates superseded by a finer review. Entries lacking explicit hashed segments, including narrative `reviewedSections`, grant no reviewed coverage. Supported exact layouts include root `segments`, `sourceFiles`, `artworkLifecycle`, `upstream.files[].segments` and the seasonal `enhancerSegments`/`supportingSegments` arrays. For duplicate source reviews, greater reviewed-line coverage takes priority, then finer partitions, then document order. Disjoint exact ranges from separate partial reviews are retained with their original hashes and provenance. Fully covered overlapping ranges are not counted twice; ambiguous partial overlap fails and requires explicit refinement. No clipped range or replacement hash is invented. Evidence document hashes bind the exact mapping and limitations used; they do not hash or certify the current native implementation. Evidence documents remain read-only; a worker's later edit invalidates `--check` until regeneration and validation succeed.

| Allowed existing evidence | Candidate source records | Evidence SHA-256 |
| --- | ---: | --- |
| [dom-bus-source-review](upstream-evidence/dom-bus-source-review.json) | 1 | `bf3d806df987eba0987fa740ed005aadd4c2fd3e916e6c99cbb44421386fd0da` |
| [snow-enhancer-source-review](upstream-evidence/snow-enhancer-source-review.json) | 1 | `f5bdb71f12e548d058114f85bf691f1d0067ccada8794b07dc85a84cbd9181d7` |
| [wallpaper-runtime-dom-review](upstream-evidence/wallpaper-runtime-dom-review.json) | 1 | `ee5d473175c79e750f8efa38a2d49aaecbbd376fa9aabd36789ea44055725375` |
| [wallpaper-recipe-store-review](upstream-evidence/wallpaper-recipe-store-review.json) | 4 | `bb832304c2587155dc63883b3d800b892f3e7df8211d14da4a595bef4f003a42` |
| [wallpaper-legacy-config-review](upstream-evidence/wallpaper-legacy-config-review.json) | 11 | `4387d59f18526a25c46f07c972f788165b79d44f3114894ce178591cf3f0d3d2` |
| [wallpaper-optics-director-review](upstream-evidence/wallpaper-optics-director-review.json) | 27 | `4fca3ddfc65fae64a1be8a260e855d5ad93b9ac3728e5bdfc8753b8b4e939bf2` |
| [i18n-core-review](upstream-evidence/i18n-core-review.json) | 1 | `5db93073599e4afc00c2a77ffcdb8e697b9e39bc474c50a50502defa0e44dcc6` |
| [seasonal-next-review](upstream-evidence/seasonal-next-review.json) | 4 | `d724dc3e96dcb6aaa76db18f447727c1f0eb4674ad139733e5d4dd2fc9b78460` |
| [thumbnail-lifecycle-review](upstream-evidence/thumbnail-lifecycle-review.json) | 0 (awaiting exact segments) | `25af3cec4863fe2c526c5075c8efa97bcdc7d8db585064f4331ff18817ceb3a8` |
| [font-runtime-review](upstream-evidence/font-runtime-review.json) | 1 | `ca1464e5a91ef55654a06e3be520ec18c19a1be61de2477eb4834ec20a4f7e90` |
| [battery-runtime-review](upstream-evidence/battery-runtime-review.json) | 1 | `1bcebf06288486c365f15aa3001ae41f563f26ad9fe0edcb379ad5aec9618441` |
| [performance-runtime-review](upstream-evidence/performance-runtime-review.json) | 2 | `44baf2d88e33efb32978a8ebe549ae4e3df1f2a2acf9f863e49a9108474f0cea` |
| [visual-accents-runtime-review](upstream-evidence/visual-accents-runtime-review.json) | 1 | `7ea5c97ab998b037280c4bc6caa1c9d97130510f757f7601d890261d9c09fde0` |
| [window-chrome-runtime-review](upstream-evidence/window-chrome-runtime-review.json) | 3 | `3864cee11cf7700d894433400b14c6d7baf4bc8543c5ad3e9f0b527caccd56fd` |
| [reading-runtime-review](upstream-evidence/reading-runtime-review.json) | 1 | `e47e095f97d7ad8d436f9508e043c3fcc3412a1e222281258fc9616118f57b97` |
| [motion-engine-runtime-review](upstream-evidence/motion-engine-runtime-review.json) | 1 | `0e593f4a68adac6fcac9a4373c97ec237c0601cfeb7562e420a1ca63f3bd10d3` |
| [focus-theme-runtime-review](upstream-evidence/focus-theme-runtime-review.json) | 2 | `99e54a300abb5e7be7d5d96a9daaf29db03d73484dac20102852bc8060df2fb2` |
| [stream-runtime-review](upstream-evidence/stream-runtime-review.json) | 1 | `4e7e01325b90b45758f4e726bab0c0a2fd390b74d00f40a8c91cb7e3bb8fee8a` |
| [animated-icons-runtime-review](upstream-evidence/animated-icons-runtime-review.json) | 2 | `88c5f543257476646bc384324ec6e8f3e1a0c920e8fb5e75eeb1ffde673ea543` |
| [caret-runtime-review](upstream-evidence/caret-runtime-review.json) | 1 | `0a155255e80a3473fd1103521495ee64f25289a146917800fdf42d3025316e4a` |
| [context-menu-runtime-review](upstream-evidence/context-menu-runtime-review.json) | 1 | `55cb54a9c0f950904da4721d77bfee5649afaf95d1f23f8bc4f1f3ef8e5e97a2` |
| [usage-runtime-review](upstream-evidence/usage-runtime-review.json) | 1 | `6bc11499c225fd2e0f8f962f33ec7ea099735fba9fb8922838f584a1c995960d` |
| [context-vial-runtime-review](upstream-evidence/context-vial-runtime-review.json) | 1 | `8826d94713f73a55bd4afe41799e8f5f52feb248a495ddd9b60b3fab29c219fc` |
| [prompt-suggester-runtime-review](upstream-evidence/prompt-suggester-runtime-review.json) | 2 | `ee7b949c51b93fee6815f82dc9c3042048973f45a3f8ede5cd6bcbb068ca6ecd` |
| [workbench-code-runtime-review](upstream-evidence/workbench-code-runtime-review.json) | 1 | `8e947129bda9c70ef6ef16fb7aa9250f89f0cadbc8f54dce416c00aeb132a69d` |
| [effort-runtime-review](upstream-evidence/effort-runtime-review.json) | 4 | `97ea07e90b08a66f46f784dcef25901a268bc4c0ef5be2224bce2732eb589620` |
| [periodic-runtime-review](upstream-evidence/periodic-runtime-review.json) | 7 | `3c585499280c60057e2ee2e8ad5b8f4b2c2c771354e07a184c828f226f74cb43` |
| [sidebar-flip-followup](upstream-evidence/sidebar-flip-followup.json) | 1 | `500b217fe1c7d8e2ee0282eaadc3bf41cdfcaccedc726dd15d885876916829f3` |
| [winter-bond-runtime-review](upstream-evidence/winter-bond-runtime-review.json) | 2 | `a3167d916398a57544910c92bb8f5b9d12b65ccb10a810984428b19fec6019d7` |

## Paths with imported review segments

The complete 750-path list and all unreviewed ranges are in the machine record. The rows below identify only paths with imported explicit reviews; a `reviewed` row asserts line coverage, with implementation differences and host boundaries retained in its source evidence.

| Upstream path | Text lines | Reviewed segments | Review state |
| --- | ---: | ---: | --- |
| `animated-icons.js` | 471 | 18 | reviewed |
| `context-menu-btw.js` | 559 | 31 | reviewed |
| `host-workbench-enhancer.js` | 1591 | 8 | partially-reviewed |
| `i18n-core.js` | 122 | 7 | reviewed |
| `model-glyph-crystal.js` | 198 | 13 | reviewed |
| `motion-engine.js` | 328 | 18 | reviewed |
| `smooth-caret.js` | 579 | 21 | reviewed |
| `src/config/schema.cjs` | 526 | 1 | partially-reviewed |
| `src/runtime/battery-power-guard.js` | 315 | 23 | reviewed |
| `src/runtime/dom-bus.js` | 632 | 11 | reviewed |
| `src/runtime/font-customizer.js` | 257 | 13 | reviewed |
| `src/runtime/holiday-snow-enhancer.js` | 797 | 11 | reviewed |
| `src/runtime/host-media-reclaim.js` | 213 | 14 | reviewed |
| `src/runtime/host-perf-accelerator.js` | 477 | 22 | reviewed |
| `src/runtime/mascot-bond-core.js` | 332 | 12 | reviewed |
| `src/runtime/mascot-winter-decor.js` | 135 | 7 | reviewed |
| `src/runtime/middle-autoscroll.js` | 321 | 10 | reviewed |
| `src/runtime/reduced-motion-guard.js` | 175 | 11 | reviewed |
| `src/runtime/sidebar-motion.js` | 98 | 11 | reviewed |
| `src/runtime/strict-input-focus.js` | 226 | 15 | reviewed |
| `src/runtime/theme-toggle.js` | 253 | 14 | reviewed |
| `src/runtime/titlebar-overlay.js` | 157 | 10 | reviewed |
| `src/runtime/visual-accents.js` | 499 | 30 | reviewed |
| `stream-choreography.js` | 1340 | 35 | reviewed |
| `ui-runtime.js` | 2529 | 25 | partially-reviewed |
| `usage-core.js` | 396 | 26 | reviewed |
| `vendor/effort-slider/effort-i18n.js` | 133 | 3 | reviewed |
| `vendor/effort-slider/slider-coexist.js` | 445 | 2 | partially-reviewed |
| `vendor/effort-slider/upstream-client.js` | 2201 | 12 | partially-reviewed |
| `vendor/periodic-picker/host-bridge.js` | 1711 | 3 | partially-reviewed |
| `vendor/periodic-picker/periodic-2d-picker.js` | 659 | 4 | partially-reviewed |
| `vendor/periodic-picker/periodic-2d-style.js` | 395 | 2 | partially-reviewed |
| `vendor/periodic-picker/periodic-2d-sync.js` | 343 | 2 | partially-reviewed |
| `vendor/periodic-picker/periodic-2d-view.js` | 511 | 3 | partially-reviewed |
| `vendor/periodic-picker/periodic-i18n-9loc.js` | 337 | 2 | partially-reviewed |
| `vendor/periodic-picker/periodic-picker.js` | 6263 | 3 | partially-reviewed |
| `vendor/prism-dock/dock-store.js` | 80 | 2 | reviewed |
| `vendor/prism-dock/dock-tab-wallpaper-optics.js` | 72 | 3 | reviewed |
| `vendor/prism-dock/dock-tab-wallpaper.js` | 324 | 5 | reviewed |
| `vendor/prompt-suggester/suggester-client.js` | 1326 | 24 | reviewed |
| `vendor/prompt-suggester/suggester-service.mjs` | 903 | 20 | reviewed |
| `vendor/wallpaper/home-plaque.js` | 512 | 1 | reviewed |
| `vendor/wallpaper/live-scene-stage.js` | 728 | 1 | reviewed |
| `vendor/wallpaper/live-scene-worker-src.js` | 36 | 1 | reviewed |
| `vendor/wallpaper/living-stage.js` | 536 | 1 | reviewed |
| `vendor/wallpaper/master-shaders.js` | 383 | 1 | reviewed |
| `vendor/wallpaper/media-preset-lifecycle.mjs` | 58 | 2 | reviewed |
| `vendor/wallpaper/media-preset-store.mjs` | 229 | 4 | reviewed |
| `vendor/wallpaper/media-recipe-store.mjs` | 186 | 4 | reviewed |
| `vendor/wallpaper/media-security.mjs` | 748 | 8 | reviewed |
| `vendor/wallpaper/mica-sampler.js` | 714 | 1 | reviewed |
| `vendor/wallpaper/optics-color.js` | 496 | 1 | reviewed |
| `vendor/wallpaper/optics-css-secondary.js` | 67 | 1 | reviewed |
| `vendor/wallpaper/optics-css-stages.js` | 165 | 1 | reviewed |
| `vendor/wallpaper/optics-css-surfaces.js` | 151 | 1 | reviewed |
| `vendor/wallpaper/optics-css-theater.js` | 92 | 1 | reviewed |
| `vendor/wallpaper/optics-css.js` | 272 | 1 | reviewed |
| `vendor/wallpaper/optics-dna.js` | 467 | 1 | reviewed |
| `vendor/wallpaper/optics-layout.js` | 284 | 1 | reviewed |
| `vendor/wallpaper/optics-tokens.js` | 663 | 1 | reviewed |
| `vendor/wallpaper/optics-vars-applier.js` | 222 | 1 | reviewed |
| `vendor/wallpaper/optics-vision.js` | 456 | 1 | reviewed |
| `vendor/wallpaper/recipe-store.mjs` | 573 | 10 | reviewed |
| `vendor/wallpaper/runtime-curator.js` | 791 | 1 | reviewed |
| `vendor/wallpaper/runtime-dom.js` | 482 | 12 | reviewed |
| `vendor/wallpaper/stage-bridge.js` | 582 | 1 | reviewed |
| `vendor/wallpaper/wallpaper-admire.js` | 123 | 1 | reviewed |
| `vendor/wallpaper/wallpaper-procedural.js` | 319 | 1 | reviewed |
| `vendor/wallpaper/wallpaper-runtime.js` | 446 | 10 | reviewed |
| `vendor/wallpaper/wallpaper-service.mjs` | 575 | 7 | reviewed |
| `vendor/wallpaper/wallpaper-state-snapshot.mjs` | 95 | 1 | reviewed |
| `vendor/wallpaper/webgl-stage.js` | 699 | 1 | reviewed |
| `vial-core.js` | 836 | 10 | reviewed |
