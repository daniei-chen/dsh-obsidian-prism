# Pinned upstream source segment inventory

The [machine record](upstream-segment-audit.json) inventories all **750 tracked paths** at Obsidian Prism commit `6a8919dd41ee5db907692d79cbf7094f18787456`, tree `3fcceaed1818a91e3d1cfd575fd1f1d62522fa45`. It includes source, assets, tests, documentation and tooling. Inventory SHA-256: `36ca72b656d2345e01837fa1423d2d836b41d2894baab3b43e5ab4c500bfcf6f`.

| Measure | Count |
| --- | ---: |
| Tracked bytes | 38928443 |
| Text / binary files | 741 / 9 |
| Text lines | 542477 |
| Files with every line explicitly reviewed | 37 |
| Files with partially reviewed lines | 3 |
| Unreviewed files | 710 |
| Imported reviewed segments | 124 |
| Reviewed / unreviewed text lines | 14457 / 528020 |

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

Only the 9 documents below may supply segments. Before import, every candidate's pinned commit, whole-file SHA-256, declared bytes where present, line count, ordered disjoint ranges, segment SHA-256 and mapping are checked. Declared native paths must exist. Seasonal source findings also qualify without inventing a per-range native mapping or status. This also validates candidates superseded by a finer review. Entries lacking explicit hashed segments, including narrative `reviewedSections`, grant no reviewed coverage. Supported exact layouts include root `segments`, `sourceFiles`, `artworkLifecycle`, `upstream.files[].segments` and the seasonal `enhancerSegments`/`supportingSegments` arrays. For duplicate source reviews, the set with more explicit segments is selected; ties use the document order below. Overlapping documents are never added together. Evidence document hashes bind the exact mapping and limitations used; they do not hash or certify the current native implementation. Evidence documents remain read-only; a worker's later edit invalidates `--check` until regeneration and validation succeed.

| Allowed existing evidence | Candidate source records | Evidence SHA-256 |
| --- | ---: | --- |
| [dom-bus-source-review](upstream-evidence/dom-bus-source-review.json) | 1 | `bf3d806df987eba0987fa740ed005aadd4c2fd3e916e6c99cbb44421386fd0da` |
| [snow-enhancer-source-review](upstream-evidence/snow-enhancer-source-review.json) | 1 | `f5bdb71f12e548d058114f85bf691f1d0067ccada8794b07dc85a84cbd9181d7` |
| [wallpaper-runtime-dom-review](upstream-evidence/wallpaper-runtime-dom-review.json) | 1 | `ee5d473175c79e750f8efa38a2d49aaecbbd376fa9aabd36789ea44055725375` |
| [wallpaper-recipe-store-review](upstream-evidence/wallpaper-recipe-store-review.json) | 4 | `bb832304c2587155dc63883b3d800b892f3e7df8211d14da4a595bef4f003a42` |
| [wallpaper-legacy-config-review](upstream-evidence/wallpaper-legacy-config-review.json) | 11 | `4387d59f18526a25c46f07c972f788165b79d44f3114894ce178591cf3f0d3d2` |
| [wallpaper-optics-director-review](upstream-evidence/wallpaper-optics-director-review.json) | 27 | `4fca3ddfc65fae64a1be8a260e855d5ad93b9ac3728e5bdfc8753b8b4e939bf2` |
| [i18n-core-review](upstream-evidence/i18n-core-review.json) | 1 | `5db93073599e4afc00c2a77ffcdb8e697b9e39bc474c50a50502defa0e44dcc6` |
| [seasonal-next-review](upstream-evidence/seasonal-next-review.json) | 4 | `2b6eb084eecf5cdd11a5f2079a9856127bb7c25aa06a842565d46657a10b09f4` |
| [thumbnail-lifecycle-review](upstream-evidence/thumbnail-lifecycle-review.json) | 0 (awaiting exact segments) | `25af3cec4863fe2c526c5075c8efa97bcdc7d8db585064f4331ff18817ceb3a8` |

## Paths with imported review segments

The complete 750-path list and all unreviewed ranges are in the machine record. The rows below identify only paths with imported explicit reviews; a `reviewed` row asserts line coverage, with implementation differences and host boundaries retained in its source evidence.

| Upstream path | Text lines | Reviewed segments | Review state |
| --- | ---: | ---: | --- |
| `i18n-core.js` | 122 | 7 | reviewed |
| `smooth-caret.js` | 579 | 1 | partially-reviewed |
| `src/config/schema.cjs` | 526 | 1 | partially-reviewed |
| `src/runtime/dom-bus.js` | 632 | 11 | reviewed |
| `src/runtime/holiday-snow-enhancer.js` | 797 | 11 | reviewed |
| `ui-runtime.js` | 2529 | 3 | partially-reviewed |
| `vendor/prism-dock/dock-store.js` | 80 | 2 | reviewed |
| `vendor/prism-dock/dock-tab-wallpaper-optics.js` | 72 | 3 | reviewed |
| `vendor/prism-dock/dock-tab-wallpaper.js` | 324 | 5 | reviewed |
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
