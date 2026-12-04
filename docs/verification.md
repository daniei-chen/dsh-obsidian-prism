# Verification record

## Standalone plugin repository

The v0.0.2 checkout passes 645 tests in 72 files, the core typecheck, the build and package verification. Its installed tarball also passes all 18 native checks with zero console errors. The plugin is built from this repository without a Harness source checkout. The local regression suite covers the schema, settings operations, native layout adapter, release discovery, release cards, optical controllers, companion controls, telemetry, optional modules and local HTTP services. The build verifies eight native client factories and one Host entry, with no app runtime or CLI in the package. The previous v0.0.1 tag and package remain unchanged.

The core typecheck covers shared settings/release/schema code and native settings, copy and layout. Host-provided browser interfaces are validated through bundle compilation and installed-host smoke tests.

## v0.0.1 installed acceptance

The original stable package was accepted in Harness `0.2.2-rc.5` on Windows. The same installed-host acceptance is retained as `tests/native-smoke.mjs` for validating independently built packages.

| Area | Acceptance |
| --- | --- |
| Reading surfaces | White main/header, near-white `#fcfcfc` sidebar, faint `#f5f5f5` boundaries. |
| Navigation | One new-chat icon, compact spacing, native projects and tools, uppercase ages, real-running spinner. |
| Effects | Home and first-send animation; exact canvas and resting image retained through six existing-chat switches. |
| Companions | Four main actors and three miniatures; interactions and stacking survive navigation. |
| Models and commands | Expanded provider models, consistent reasoning typography, compact white localized add menu. |
| Statistics | Separate speed/cache/context cards with explicit missing capacity. |
| Updates | Transparent whale icon and update card above the introduction; both update entries preserve operation state. |

The v0.0.1 release validation recorded 16 installed-package checks with zero console errors, 1,169 tests across the previous development workspace and 34 built-browser scenarios. That broader Harness workspace is not part of the standalone repository. Current plugin test counts are printed by `pnpm test`; the old workspace total is not presented as the size of this suite.

## v0.0.2 installed acceptance

The installed package retains the previous checks and adds official seasonal snow, painted companions after visible window blur, and a second provider's read-only reasoning preview without changing the selected model. The original seasonal routines have a source-integrity test and retain their official date window; see [source provenance](seasonal-source.md).

Speed, cache and context now have one heading each, 232px width, 22px primary values and compact detail rows. The synthetic native fixture measures 147px, 152px and 166px high respectively, compared with the rejected cache panel's approximately 316 × 295px. The installed smoke asserts the size limit, absence of repeated navigation and clearance above the input and pet stage. A positioning regression covers the extra size observers and their teardown. Manual browser review covers all three cards in light and dark mode, Escape/close behavior, the unknown-capacity message, and a 390 × 844px window without horizontal overflow. Actual model capacity is also covered by component tests.

Generated packages, private authentication URLs, source investigation, comparison sheets and acceptance screenshots stay under ignored `.artifacts/` rather than being distributed as plugin source.

## Limits

All demonstration content is synthetic and model streaming uses a deterministic local service. No real model requests were made. Windows browser evidence does not establish macOS/Linux desktop behavior. The plugin cannot invent context capacity that the host has not supplied.

Screenshots in [images](images) are captured from the actual native plugin, including [home](images/prism-home.jpg), [conversation](images/prism-chat.jpg), and [theme settings](images/settings.png).
