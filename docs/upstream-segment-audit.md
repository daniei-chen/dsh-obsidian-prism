# Pinned upstream source segment inventory

The [machine record](upstream-segment-audit.json) inventories all **750 tracked paths** at Obsidian Prism commit `6a8919dd41ee5db907692d79cbf7094f18787456`, tree `3fcceaed1818a91e3d1cfd575fd1f1d62522fa45`. It includes source, assets, tests, documentation and tooling. Inventory SHA-256: `36ca72b656d2345e01837fa1423d2d836b41d2894baab3b43e5ab4c500bfcf6f`.

| Measure | Count |
| --- | ---: |
| Tracked bytes | 38928443 |
| Text / binary files | 741 / 9 |
| Text lines | 542477 |
| Files with every line explicitly reviewed | 149 |
| Files with partially reviewed lines | 11 |
| Unreviewed files | 590 |
| Imported reviewed segments | 4109 |
| Reviewed / unreviewed text lines | 62973 / 479504 |

Schema 5 stores range SHA-256 values as unpadded base64url. State and source status use zero-based indices into [unreviewed, reviewed] and [adapted, adapted-with-differences, host-specific, retained, retained-with-owned-lifetime, partial, no-active-consumer, native-owned, reviewed] respectively. It stores ranges as tuples in this order: startLine, endLine, state, sha256, evidence, pointer, sourceStatus, sourcePointer, hashMode. Evidence uses zero-based indices into the evidence list; [file, segment] expands to /sourceFiles/{file}/segments/{segment}. Other pointers stay literal. Trailing absent fields are omitted. Use `parseAudit` to expand these or read schema 2, 3 and 4 records. Entirely unreviewed files retain their implicit full range. Partial reviews retain explicit gaps and all reviewed segments retain their evidence and hashes.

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

Only the 101 documents below may supply segments. Before import, every candidate's pinned commit, whole-file SHA-256, declared bytes where present, line count, ordered disjoint ranges, segment SHA-256 and mapping are checked. Declared native paths must exist. Seasonal source findings also qualify without inventing a per-range native mapping or status. This also validates candidates superseded by a finer review. Entries lacking explicit hashed segments, including narrative `reviewedSections`, grant no reviewed coverage. Supported exact layouts include root `segments`, `sourceFiles`, `artworkLifecycle`, `upstream.files[].segments` and the seasonal `enhancerSegments`/`supportingSegments` arrays. For duplicate source reviews, greater reviewed-line coverage takes priority, then finer partitions, then document order. Disjoint exact ranges from separate partial reviews are retained with their original hashes and provenance. Fully covered overlapping ranges are not counted twice; ambiguous partial overlap fails and requires explicit refinement. No clipped range or replacement hash is invented. Evidence document hashes bind the exact mapping and limitations used; they do not hash or certify the current native implementation. Evidence documents remain read-only; a worker's later edit invalidates `--check` until regeneration and validation succeed.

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
| [prompt-suggester-runtime-review](upstream-evidence/prompt-suggester-runtime-review.json) | 2 | `118e6c5c32d6f7eb7c5e8fe64afe8375139ddf9735d0f87722a410ce2c45f5c5` |
| [home-studio-runtime-review](upstream-evidence/home-studio-runtime-review.json) | 2 | `77b099e392b8ba0c69ff1eff17923a7a356139d6edc132a2d474dfda7ead3014` |
| [mascot-codex-runtime-review](upstream-evidence/mascot-codex-runtime-review.json) | 1 | `5a5dcb4240a3b3d311a15b3727d29d1c46c2bedc93e0932f96015d43b6623db9` |
| [ripple-worker-runtime-review](upstream-evidence/ripple-worker-runtime-review.json) | 1 | `903f92b710da4a6b54f5df39e1d2fd1f8bd660b883dc8d5468898cff484b7b06` |
| [host-style-runtime-review](upstream-evidence/host-style-runtime-review.json) | 1 | `f543eb78b0e51782dcfcdbaf09b2f2cf71e0eb793b68be558cd77f0ba69e6cea` |
| [orch-crystal-runtime-review](upstream-evidence/orch-crystal-runtime-review.json) | 1 | `a49f3e94d24a9ea1500d353e0a428eec372d39455a0be446b36e775d0ba687f8` |
| [mascot-hop-runtime-review](upstream-evidence/mascot-hop-runtime-review.json) | 1 | `70c1d3a8b735abdbfa0b7582dc1780b9bc21c59a37035e9c7e669c8f812a5c61` |
| [settings-extension-runtime-review](upstream-evidence/settings-extension-runtime-review.json) | 2 | `02a12194dcace9c089aae8451e7d84f3c97055e0086fb8eb4fbf647b24e7b865` |
| [turkish-locale-runtime-review](upstream-evidence/turkish-locale-runtime-review.json) | 1 | `823949a6459426908099a59aae3b2a37e1f7a0430eed3b20b73cbdeb78f9eb2e` |
| [mascot-bond-locale-runtime-review](upstream-evidence/mascot-bond-locale-runtime-review.json) | 1 | `d92f59801a9c6863880517d64e6903b3df43d25699f57cb4078290110be520e1` |
| [wallpaper-gallery-runtime-review](upstream-evidence/wallpaper-gallery-runtime-review.json) | 2 | `f6e0e75c13100e508362163550868207e2a8f0d15be930fc684478a61e4e20c7` |
| [inline-diff-runtime-review](upstream-evidence/inline-diff-runtime-review.json) | 1 | `e9d1014a48f9edbb604e685d4912bb6d9fcfe4c0024e13d4afdcdd1e982c2eb8` |
| [composer-drafts-runtime-review](upstream-evidence/composer-drafts-runtime-review.json) | 2 | `757a6f6ef5d07161b2b2b76064b6cccc6c6c20d3a2e3116839fb3070766655aa` |
| [context-guard-runtime-review](upstream-evidence/context-guard-runtime-review.json) | 3 | `b0b8768840d8f70a65fa0d646e2f749ca35bd9d9e3bdb429d289c8277edd7378` |
| [telemetry-popover-runtime-review](upstream-evidence/telemetry-popover-runtime-review.json) | 1 | `cc6c9c66b290d619a71f921b7a09da94ec0a923bcf1b8a5e0db6886b5ff0fe98` |
| [model-sync-runtime-review](upstream-evidence/model-sync-runtime-review.json) | 1 | `594b6c2a7c438bf85351081fb50e9fa4ee6cd207d42cec444a96535b1a1f26a0` |
| [pulse-speed-runtime-review](upstream-evidence/pulse-speed-runtime-review.json) | 2 | `55c1f888b9c35bed70774d84cd7efe16d359b0545d4e55178ebdaf263cd06ab9` |
| [prompt-enhancer-runtime-review](upstream-evidence/prompt-enhancer-runtime-review.json) | 3 | `0473868e4c043c9c8a67bde07fae7f68de0c255de341928790f6ee1c1daad061` |
| [terminal-font-runtime-review](upstream-evidence/terminal-font-runtime-review.json) | 1 | `5507afedc2282d8725f70ae55dda0f29c0fba2da1aa9e9e659c303bbe86a204e` |
| [wallpaper-hud-runtime-review](upstream-evidence/wallpaper-hud-runtime-review.json) | 3 | `7bd88285a7bc85586c10c0d81028986be17f836c6d5197426546795e3989526b` |
| [sidebar-tab-marks-runtime-review](upstream-evidence/sidebar-tab-marks-runtime-review.json) | 2 | `15acbc7ad7367fc5b5eea4141fcafc20712ae2fb15088b2d53dc0607311bbee8` |
| [sidebar-constants-runtime-review](upstream-evidence/sidebar-constants-runtime-review.json) | 1 | `f4e77ca567bc6fbaf93da0325e3f0a5fe29aaac8a833a46357511e4959487aad` |
| [sidebar-hover-runtime-review](upstream-evidence/sidebar-hover-runtime-review.json) | 1 | `08551c88c2cc78a9d0dfb9fb46d996e28bf7846d247e6210021391b506ee357e` |
| [sidebar-tab-motion-runtime-review](upstream-evidence/sidebar-tab-motion-runtime-review.json) | 1 | `3f669c4557cac164714c7f6a2e414cb86c03028a3a2dc329ae0b17f9ec6085c5` |
| [suggester-settings-runtime-review](upstream-evidence/suggester-settings-runtime-review.json) | 1 | `0845989dda7a7c5675656831cdf5fecaf926a3d5b16c71d15a87a8d02d5f33c3` |
| [effort-coexist-runtime-review](upstream-evidence/effort-coexist-runtime-review.json) | 1 | `d00db9a51999ba563a34c998fb5590091b51cbb3f85b57de4c3681bc3b6c30fd` |
| [effort-client-runtime-review](upstream-evidence/effort-client-runtime-review.json) | 1 | `bda728ca7dd0b41723e235ff651975fe7c08c2df3c89cf5e589bdab962c3a1a1` |
| [custom-assets-client-runtime-review](upstream-evidence/custom-assets-client-runtime-review.json) | 1 | `17471f3d9de38bae6559f498090c8e02231cd9d0a1fd46109924c83de81a0194` |
| [partitions-client-runtime-review](upstream-evidence/partitions-client-runtime-review.json) | 1 | `ee4fce5e730e044ede6df437afba9ce2518c4bd0353e9c985e317e6dc61bf175` |
| [partitions-host-runtime-review](upstream-evidence/partitions-host-runtime-review.json) | 1 | `5bb0d75981a21adaa2f9a28ff9efe27ae39cc27616b52dc2bf6d3ed04f6cacf7` |
| [partitions-ui-runtime-review](upstream-evidence/partitions-ui-runtime-review.json) | 1 | `167f3f4de150302cf281568f3ce0b4bed1f3ae7a3ed75f724a9978bc101daf3c` |
| [enhancer-helpers-runtime-review](upstream-evidence/enhancer-helpers-runtime-review.json) | 1 | `116cfb175786989867fbdcbfd916bf9b43e47c8a85f0e848c4c8f2825fc4277e` |
| [enhancer-service-runtime-review](upstream-evidence/enhancer-service-runtime-review.json) | 1 | `4a3f2b0f19fbf65c380c3e46161f4e338d810a5219124302df7526fb09e1e79d` |
| [enhancer-rpc-runtime-review](upstream-evidence/enhancer-rpc-runtime-review.json) | 1 | `9c1ad57f7424b8126de32592316846dba0f4a2b5d6b8273d4d0f5e469e91a781` |
| [dock-ai-runtime-review](upstream-evidence/dock-ai-runtime-review.json) | 1 | `0f974ce2c45e40a7cc2ad9f79d83f20e04be17f40131b05680651c2d5365c813` |
| [dock-about-runtime-review](upstream-evidence/dock-about-runtime-review.json) | 1 | `f3d7bc08aa02b09d38507af5b334642dbea6e51cc92936c4119fbc9d2279d2c7` |
| [dock-profiles-runtime-review](upstream-evidence/dock-profiles-runtime-review.json) | 1 | `9395513e51efc8e42eb10146b19e35d22918f4e1610fa3d9bce5a43f638178b1` |
| [llm-profiles-service-runtime-review](upstream-evidence/llm-profiles-service-runtime-review.json) | 1 | `ee481989db8b3078aa32a9801edbae6199d470f176de76b4f3484ca6570a4c32` |
| [llm-profiles-ops-runtime-review](upstream-evidence/llm-profiles-ops-runtime-review.json) | 1 | `cd3fb75c1d5f96db42fc9498ec9559b548390d93a11c2b09d29854d5970b34ef` |
| [llm-legacy-sync-runtime-review](upstream-evidence/llm-legacy-sync-runtime-review.json) | 1 | `768025585d9aeb05b89b632eb0da90ed496c861e34db7fb5fa23ccbe0e496a01` |
| [tavern-stage-runtime-review](upstream-evidence/tavern-stage-runtime-review.json) | 1 | `f3bd76e226d7f3e548613a53fdc65dd60b0a8faca7a9e477d671e2de095885fe` |
| [dock-mascot-runtime-review](upstream-evidence/dock-mascot-runtime-review.json) | 1 | `1d81d98c00ef1f136fe06e0d90aa387c359dc0644a878c715876165771bb0ddb` |
| [dock-appearance-runtime-review](upstream-evidence/dock-appearance-runtime-review.json) | 1 | `a4cdeacef41b4fe35a8ec42c15aa57caa3e664eab6883ca9e253f94c4e1157cb` |
| [dock-workspace-runtime-review](upstream-evidence/dock-workspace-runtime-review.json) | 1 | `f73f2beecfed45ed2e9b2a449cd8b8100c89414eacfb9817fec421ea1668bb47` |
| [conv-aura-runtime-review](upstream-evidence/conv-aura-runtime-review.json) | 1 | `16938949fb05d10a5a14f87aa8df399b53d87cbc8368c5e5988369ee582a110a` |
| [home-ripple-host-runtime-review](upstream-evidence/home-ripple-host-runtime-review.json) | 1 | `299722da4c500d10e99d47c5bfb3b42fb7bb5c1c8a4db2e336e749c5d5ec087a` |
| [crystal-prism-core-runtime-review](upstream-evidence/crystal-prism-core-runtime-review.json) | 1 | `7f79f52ac77e5ab6e9593f33b193e2ea361c1d30df53fdd3e33a2812c60a3b1b` |
| [home-studio-panel-runtime-review](upstream-evidence/home-studio-panel-runtime-review.json) | 1 | `ca40c053e7f572b8c691979343baf587c3f027b0e0cbc92aa8c0cefbd0c62ca1` |
| [prism-rim-canvas-runtime-review](upstream-evidence/prism-rim-canvas-runtime-review.json) | 1 | `08d3199acd6589fcffe4b1785b63584b3ddedd23a8383f6c2f19e97c569fcac7` |
| [dock-we-props-parser-runtime-review](upstream-evidence/dock-we-props-parser-runtime-review.json) | 1 | `ff438c6f64aa6662fc3416625373970265976f3480dfa3e6bb7eb7f9ad7f69fb` |
| [wallpaper-slot-selection-runtime-review](upstream-evidence/wallpaper-slot-selection-runtime-review.json) | 2 | `65e06aaa7bc075048867d17a2f49ecfa5f065594c288a0231698d84374fec87e` |
| [dock-shell-runtime-review](upstream-evidence/dock-shell-runtime-review.json) | 1 | `dd2d02094f1908a9540e5e208566d8cd8404b21cf12116c3608bd476bd04087b` |
| [dock-host-trigger-runtime-review](upstream-evidence/dock-host-trigger-runtime-review.json) | 1 | `e2b216d8376e588a828508d8a8136d92f4d10fe41ef8d7959c9fa6ec13e24dc5` |
| [dock-ui-kit-runtime-review](upstream-evidence/dock-ui-kit-runtime-review.json) | 1 | `241dc3db2c08e36091fd9bb5a6db8d70b5d8d3b13adab9a38ea461aad36b2447` |
| [dock-bridges-runtime-review](upstream-evidence/dock-bridges-runtime-review.json) | 1 | `5cfa93723fb9b6f58aa25002bbc3e05775c89f28bca27e15ebf8663c494086c9` |
| [dock-i18n-runtime-review](upstream-evidence/dock-i18n-runtime-review.json) | 2 | `e53c5494bd679789ba9fc201aa81023e3d041a76432fa9b4752b3f98f94cd7d4` |
| [dock-i18n-v2-runtime-review](upstream-evidence/dock-i18n-v2-runtime-review.json) | 2 | `0874d18c2460b79c7240675f294abcf9c72ef90875c7afb5db86e0b399beef7c` |
| [dock-system-runtime-review](upstream-evidence/dock-system-runtime-review.json) | 2 | `155c7b72496a99d5c9eea75768bd3cd27cc941669de5f32f8cd8622874d1a9f9` |
| [wallpaper-media-i18n-runtime-review](upstream-evidence/wallpaper-media-i18n-runtime-review.json) | 2 | `87b464f381499809895ed429f720c648478dd11ac8de712da105d15ba7546dc0` |
| [dock-tokens-runtime-review](upstream-evidence/dock-tokens-runtime-review.json) | 1 | `96163f4d5c55a136e352fdd80dc36959795bc32a12e476af900b6d65763ab200` |
| [wallpaper-settings-ui-runtime-review](upstream-evidence/wallpaper-settings-ui-runtime-review.json) | 1 | `22a755e56d2eed740691168f7bff25cc15f5eaa9c1a5e4e53fa9a03e66026b3e` |
| [wallpaper-actions-helper-runtime-review](upstream-evidence/wallpaper-actions-helper-runtime-review.json) | 1 | `c1697c12ed80a6c9a9324182176f5cfd91848fe28483198aeb8083ab7297f580` |
| [overlay-scrollbar-clip-runtime-review](upstream-evidence/overlay-scrollbar-clip-runtime-review.json) | 1 | `e7bca1a6fa851a44c2f2d704aa856c4040b62bd058f60379ce1fc053075173f3` |
| [custom-assets-i18n-runtime-review](upstream-evidence/custom-assets-i18n-runtime-review.json) | 1 | `c1bfe73f0bed898f60255fe60d401ade1c2735538abbce68f1a0739eaa9a1b5e` |
| [custom-css-io-runtime-review](upstream-evidence/custom-css-io-runtime-review.json) | 1 | `23df4ad4e431b27cb427b0fe72f6645daae40ace5241565c751473de6d43a1a4` |
| [fs-atomic-runtime-review](upstream-evidence/fs-atomic-runtime-review.json) | 1 | `f4cead2294b2b1bb096ea2145d22db3fabf3b62b4245168a73599bb61de3b2ad` |
| [fs-safe-runtime-review](upstream-evidence/fs-safe-runtime-review.json) | 1 | `f46bfab3082f36570085cb968f16d7b9ee167a8cc27b64a76f89d276ef8962db` |
| [process-file-lock-runtime-review](upstream-evidence/process-file-lock-runtime-review.json) | 1 | `2e33dacf5c1a80d2cd313d3e360acaab153376401be65b4f09540d28c84a9f7c` |
| [dock-components-runtime-review](upstream-evidence/dock-components-runtime-review.json) | 1 | `385eff98d84365879e3bdbbe4967a652b5bdca2302996664f368d6cbe44383fe` |
| [dock-layout-runtime-review](upstream-evidence/dock-layout-runtime-review.json) | 1 | `79755b472ac87dac240a159c7362b3015b19c2c84e651f19f05e4beb49b3e804` |
| [dock-we-props-runtime-review](upstream-evidence/dock-we-props-runtime-review.json) | 1 | `de442d2926524aee80e437b14c1fe4f49ff29487d06ed0b8850971065892a080` |
| [host-i18n-reverse-runtime-review](upstream-evidence/host-i18n-reverse-runtime-review.json) | 1 | `6f33ed89905b3899bea4f314f3f5b2b5e8ce9316200c84bc97bde13549aada6b` |
| [workbench-code-runtime-review](upstream-evidence/workbench-code-runtime-review.json) | 1 | `8e947129bda9c70ef6ef16fb7aa9250f89f0cadbc8f54dce416c00aeb132a69d` |
| [effort-runtime-review](upstream-evidence/effort-runtime-review.json) | 4 | `97ea07e90b08a66f46f784dcef25901a268bc4c0ef5be2224bce2732eb589620` |
| [periodic-runtime-review](upstream-evidence/periodic-runtime-review.json) | 7 | `32f3cc0db274d733bc013cd6f63d03bca129da6c0157b352c2c50b9b8394bac7` |
| [periodic-render-scheduling-review](upstream-evidence/periodic-render-scheduling-review.json) | 2 | `0b593c86de7e13415bbda859fb622e22cb166e276efcb9ee395d4a6ee1ee4391` |
| [sidebar-flip-followup](upstream-evidence/sidebar-flip-followup.json) | 1 | `500b217fe1c7d8e2ee0282eaadc3bf41cdfcaccedc726dd15d885876916829f3` |
| [winter-bond-runtime-review](upstream-evidence/winter-bond-runtime-review.json) | 2 | `a3167d916398a57544910c92bb8f5b9d12b65ccb10a810984428b19fec6019d7` |

## Paths with imported review segments

The complete 750-path list and all unreviewed ranges are in the machine record. The rows below identify only paths with imported explicit reviews; a `reviewed` row asserts line coverage, with implementation differences and host boundaries retained in its source evidence.

| Upstream path | Text lines | Reviewed segments | Review state |
| --- | ---: | ---: | --- |
| `animated-icons.js` | 471 | 18 | reviewed |
| `context-menu-btw.js` | 559 | 31 | reviewed |
| `conv-aura.js` | 813 | 12 | reviewed |
| `crystal-prism-core.js` | 1039 | 46 | reviewed |
| `home-ripple-host.js` | 525 | 23 | reviewed |
| `home-studio-panel.js` | 734 | 55 | reviewed |
| `host-workbench-enhancer.js` | 1591 | 8 | partially-reviewed |
| `i18n-core.js` | 122 | 7 | reviewed |
| `model-glyph-crystal.js` | 198 | 13 | reviewed |
| `motion-engine.js` | 328 | 18 | reviewed |
| `prism-rim-canvas.js` | 577 | 24 | reviewed |
| `smooth-caret.js` | 579 | 21 | reviewed |
| `src/config/schema.cjs` | 526 | 1 | partially-reviewed |
| `src/daemon/llm-legacy-sync.mjs` | 604 | 70 | reviewed |
| `src/daemon/llm-profiles-ops.mjs` | 605 | 75 | reviewed |
| `src/daemon/llm-profiles-service.mjs` | 770 | 69 | reviewed |
| `src/daemon/prompt-enhancer-rpc.mjs` | 136 | 27 | reviewed |
| `src/runtime/battery-power-guard.js` | 315 | 23 | reviewed |
| `src/runtime/dom-bus.js` | 632 | 11 | reviewed |
| `src/runtime/font-customizer.js` | 257 | 13 | reviewed |
| `src/runtime/holiday-snow-enhancer.js` | 797 | 11 | reviewed |
| `src/runtime/home-studio-expand.js` | 523 | 25 | reviewed |
| `src/runtime/home-studio-storage.js` | 161 | 16 | reviewed |
| `src/runtime/host-media-reclaim.js` | 213 | 14 | reviewed |
| `src/runtime/host-perf-accelerator.js` | 477 | 22 | reviewed |
| `src/runtime/host-style-index.js` | 76 | 9 | reviewed |
| `src/runtime/i18n-ext-beta4.js` | 452 | 23 | reviewed |
| `src/runtime/i18n-tr-locale.js` | 357 | 33 | reviewed |
| `src/runtime/mascot-bond-core.js` | 332 | 12 | reviewed |
| `src/runtime/mascot-bond-i18n.js` | 309 | 21 | reviewed |
| `src/runtime/mascot-codex-ui.js` | 688 | 22 | reviewed |
| `src/runtime/mascot-hop-transition.js` | 539 | 45 | reviewed |
| `src/runtime/mascot-winter-decor.js` | 135 | 7 | reviewed |
| `src/runtime/middle-autoscroll.js` | 321 | 10 | reviewed |
| `src/runtime/orch-crystal-panel.js` | 260 | 19 | reviewed |
| `src/runtime/reduced-motion-guard.js` | 175 | 11 | reviewed |
| `src/runtime/ripple-worker.js` | 333 | 19 | reviewed |
| `src/runtime/settings-ext-beta4.js` | 743 | 44 | reviewed |
| `src/runtime/sidebar-motion.js` | 98 | 11 | reviewed |
| `src/runtime/strict-input-focus.js` | 226 | 15 | reviewed |
| `src/runtime/theme-toggle.js` | 253 | 14 | reviewed |
| `src/runtime/titlebar-overlay.js` | 157 | 10 | reviewed |
| `src/runtime/visual-accents.js` | 499 | 30 | reviewed |
| `src/utils/custom-css-io.cjs` | 517 | 9 | reviewed |
| `src/utils/fs-atomic.cjs` | 398 | 10 | reviewed |
| `src/utils/fs-safe.cjs` | 214 | 9 | reviewed |
| `src/utils/process-file-lock.cjs` | 201 | 9 | reviewed |
| `stream-choreography.js` | 1340 | 35 | reviewed |
| `ui-runtime.js` | 2529 | 25 | partially-reviewed |
| `usage-core.js` | 396 | 26 | reviewed |
| `vendor/composer-drafts/composer-drafts-client.js` | 627 | 29 | reviewed |
| `vendor/composer-drafts/composer-drafts-dom.js` | 293 | 16 | reviewed |
| `vendor/context-guard/context-guard-client.js` | 714 | 29 | reviewed |
| `vendor/context-guard/context-guard-i18n.js` | 170 | 9 | reviewed |
| `vendor/context-guard/context-guard-shield.js` | 682 | 35 | reviewed |
| `vendor/custom-assets/custom-assets-client.js` | 397 | 42 | reviewed |
| `vendor/custom-assets/custom-assets-i18n.js` | 473 | 6 | reviewed |
| `vendor/custom-assets/terminal-font-sync.js` | 777 | 36 | reviewed |
| `vendor/effort-slider/effort-i18n.js` | 133 | 3 | reviewed |
| `vendor/effort-slider/model-sync-helper.js` | 721 | 29 | reviewed |
| `vendor/effort-slider/slider-coexist.js` | 445 | 42 | reviewed |
| `vendor/effort-slider/upstream-client.js` | 2201 | 168 | reviewed |
| `vendor/host-i18n/reverse-patterns.js` | 637 | 4 | reviewed |
| `vendor/inline-diff/inline-diff-client.js` | 643 | 32 | reviewed |
| `vendor/periodic-picker/host-bridge.js` | 1711 | 3 | partially-reviewed |
| `vendor/periodic-picker/keyboard-3d-gl.js` | 12519 | 7 | partially-reviewed |
| `vendor/periodic-picker/periodic-2d-picker.js` | 659 | 4 | partially-reviewed |
| `vendor/periodic-picker/periodic-2d-style.js` | 395 | 2 | partially-reviewed |
| `vendor/periodic-picker/periodic-2d-sync.js` | 343 | 2 | partially-reviewed |
| `vendor/periodic-picker/periodic-2d-view.js` | 511 | 3 | partially-reviewed |
| `vendor/periodic-picker/periodic-i18n-9loc.js` | 337 | 2 | partially-reviewed |
| `vendor/periodic-picker/periodic-picker.js` | 6263 | 4 | partially-reviewed |
| `vendor/prism-dock/dock-bridges.js` | 228 | 64 | reviewed |
| `vendor/prism-dock/dock-components.css` | 477 | 88 | reviewed |
| `vendor/prism-dock/dock-host-trigger.js` | 271 | 64 | reviewed |
| `vendor/prism-dock/dock-i18n-cjk.js` | 91 | 74 | reviewed |
| `vendor/prism-dock/dock-i18n-latin.js` | 107 | 88 | reviewed |
| `vendor/prism-dock/dock-i18n-v2-cjk.js` | 91 | 75 | reviewed |
| `vendor/prism-dock/dock-i18n-v2-latin.js` | 107 | 89 | reviewed |
| `vendor/prism-dock/dock-layout.css` | 481 | 61 | reviewed |
| `vendor/prism-dock/dock-mascot-stage.js` | 385 | 59 | reviewed |
| `vendor/prism-dock/dock-shell.js` | 224 | 49 | reviewed |
| `vendor/prism-dock/dock-store.js` | 80 | 2 | reviewed |
| `vendor/prism-dock/dock-tab-ai-profiles.js` | 166 | 48 | reviewed |
| `vendor/prism-dock/dock-tab-ai.js` | 303 | 60 | reviewed |
| `vendor/prism-dock/dock-tab-appearance.js` | 121 | 74 | reviewed |
| `vendor/prism-dock/dock-tab-mascot.js` | 132 | 55 | reviewed |
| `vendor/prism-dock/dock-tab-system-about.js` | 52 | 14 | reviewed |
| `vendor/prism-dock/dock-tab-system-modules.js` | 160 | 33 | reviewed |
| `vendor/prism-dock/dock-tab-system.js` | 243 | 56 | reviewed |
| `vendor/prism-dock/dock-tab-wallpaper-optics.js` | 72 | 3 | reviewed |
| `vendor/prism-dock/dock-tab-wallpaper.js` | 324 | 5 | reviewed |
| `vendor/prism-dock/dock-tab-workspace.js` | 161 | 49 | reviewed |
| `vendor/prism-dock/dock-tokens.css` | 277 | 54 | reviewed |
| `vendor/prism-dock/dock-ui-kit.js` | 141 | 32 | reviewed |
| `vendor/prism-dock/dock-we-props-parser.js` | 176 | 13 | reviewed |
| `vendor/prism-dock/dock-we-props.js` | 554 | 88 | reviewed |
| `vendor/prism-dock/dock-wp-gallery-filter.js` | 200 | 20 | reviewed |
| `vendor/prism-dock/dock-wp-gallery.js` | 228 | 22 | reviewed |
| `vendor/project-partitions/partitions-client.js` | 714 | 59 | reviewed |
| `vendor/project-partitions/partitions-host.js` | 685 | 71 | reviewed |
| `vendor/project-partitions/partitions-ui.js` | 330 | 51 | reviewed |
| `vendor/prompt-enhancer/enhancer-helpers.mjs` | 445 | 74 | reviewed |
| `vendor/prompt-enhancer/enhancer-service.mjs` | 381 | 61 | reviewed |
| `vendor/prompt-enhancer/prompt-enhancer-client.js` | 681 | 51 | reviewed |
| `vendor/prompt-enhancer/prompt-enhancer-i18n.js` | 341 | 14 | reviewed |
| `vendor/prompt-enhancer/prompt-enhancer-panel.js` | 184 | 19 | reviewed |
| `vendor/prompt-suggester/suggester-client.js` | 1326 | 24 | reviewed |
| `vendor/prompt-suggester/suggester-service.mjs` | 903 | 20 | reviewed |
| `vendor/prompt-suggester/suggester-settings-ui.js` | 1007 | 66 | reviewed |
| `vendor/pulse-dashboard/capsule-skin.js` | 486 | 52 | reviewed |
| `vendor/pulse-dashboard/telemetry-popover-layout.js` | 112 | 17 | reviewed |
| `vendor/pulse-dashboard/telemetry-speed-card.js` | 134 | 25 | reviewed |
| `vendor/side-panel-vtabs/vtabs-collapsed-ux.js` | 662 | 47 | reviewed |
| `vendor/side-panel-vtabs/vtabs-constants.js` | 615 | 61 | reviewed |
| `vendor/side-panel-vtabs/vtabs-dom-actions.js` | 579 | 29 | reviewed |
| `vendor/side-panel-vtabs/vtabs-motion.js` | 478 | 37 | reviewed |
| `vendor/side-panel-vtabs/vtabs-theme.css` | 251 | 22 | reviewed |
| `vendor/wallpaper/home-plaque.js` | 512 | 1 | reviewed |
| `vendor/wallpaper/hud-i18n.js` | 173 | 14 | reviewed |
| `vendor/wallpaper/hud-styles.js` | 144 | 18 | reviewed |
| `vendor/wallpaper/live-scene-stage.js` | 728 | 1 | reviewed |
| `vendor/wallpaper/live-scene-worker-src.js` | 36 | 1 | reviewed |
| `vendor/wallpaper/living-stage.js` | 536 | 1 | reviewed |
| `vendor/wallpaper/master-shaders.js` | 383 | 1 | reviewed |
| `vendor/wallpaper/media-blob-reader.mjs` | 68 | 12 | reviewed |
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
| `vendor/wallpaper/settings-ui-i18n.js` | 79 | 20 | reviewed |
| `vendor/wallpaper/slot-media-resolver.mjs` | 154 | 12 | reviewed |
| `vendor/wallpaper/stage-bridge.js` | 582 | 1 | reviewed |
| `vendor/wallpaper/steam-selection.mjs` | 156 | 11 | reviewed |
| `vendor/wallpaper/wallpaper-actions-helper.mjs` | 276 | 31 | reviewed |
| `vendor/wallpaper/wallpaper-admire.js` | 123 | 1 | reviewed |
| `vendor/wallpaper/wallpaper-hud.js` | 488 | 36 | reviewed |
| `vendor/wallpaper/wallpaper-procedural.js` | 319 | 1 | reviewed |
| `vendor/wallpaper/wallpaper-runtime.js` | 446 | 10 | reviewed |
| `vendor/wallpaper/wallpaper-service.mjs` | 575 | 7 | reviewed |
| `vendor/wallpaper/wallpaper-settings-ui.js` | 333 | 58 | reviewed |
| `vendor/wallpaper/wallpaper-state-snapshot.mjs` | 95 | 1 | reviewed |
| `vendor/wallpaper/webgl-stage.js` | 699 | 1 | reviewed |
| `vendor/workbench/overlay-scrollbar-clip.js` | 302 | 30 | reviewed |
| `vial-core.js` | 836 | 10 | reviewed |
