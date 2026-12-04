# Verification record

## Standalone plugin repository

The v0.0.4 checkout passes 657 tests in 75 files, the core typecheck, the build and package verification. Installed acceptance covers 18 theme checks and five native browser/guide checks, with zero page errors. The plugin is built from this repository without a Harness source checkout. The local regression suite covers the schema, settings operations, native layout adapter, release discovery, release cards, optical controllers, companion controls, telemetry, optional modules and local HTTP services. The build verifies eight native client factories and one Host entry, with no app runtime or CLI in the package. Previous published tags and assets remain unchanged.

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

## v0.0.4 installed acceptance

- The Windows caption sampler from the shipped preload reads pure white. The
  separate sidebar remains `#fcfcfc`; title-row color changes do not darken the
  conversation or side tools. The desktop archive is read only.
- Native browser tests open a local deterministic website from the guide and
  a transcript link. Both saved link destinations are exercised; the default
  browser opens a new window without creating an Omni URL preview. File and
  Mermaid previews remain covered separately.
- The guide opens registered tools through native tab actions, filters titles,
  accepts HTTP(S) addresses, and lists visited origins and paths. The fixture
  exposes files, terminal and browser. Unavailable ChatGPT-specific products
  are not represented as working tools. A 390px view has no horizontal overflow.
- Speed, cache and context cards remain 232px wide and sit 8px above the
  composer. They no longer avoid or move with the pet stage.
- The Remote installation dependency is explicitly declared. Automatic reads
  are deduplicated for one minute and manual checks bypass the cache. Both
  entries share one installation lane. Unit regressions verify stable-only
  discovery, actionable diagnostics/log paths, manifest confirmation, and
  recovery of a pending restart after module recreation.

Native upgrade acceptance uses a separate profile and a controlled 0.0.3 test
baseline containing the production controller. Its local deterministic catalog
points to the actual 0.0.4 package. Clicking **Install update** exercises the
real Harness Remote, package manager, installed manifest and settings. This
baseline is not a public release. Published 0.0.1/0.0.2 client buttons cannot
acquire a missing service declaration retroactively; the native Add Plugin
dialog is the documented one-time bootstrap path.

Browser layout was compared against the supplied 832 × 1317 screenshot at CSS
density 1, including the search field, cards and recent items. The guide keeps
native tool icons and labels. Static inspection of the installed browser used
REA evidence `ev_b685475a9dd5da9008476c3182b02e12095797a5a21eea107987ff722ea703c1`;
static findings do not substitute for browser tests. No ChatGPT source was
available locally, so its screenshots are the visual reference.

## Limits

All demonstration content is synthetic and model streaming uses a deterministic local service. No real model requests were made. Windows browser evidence does not establish macOS/Linux desktop behavior. The plugin cannot invent context capacity that the host has not supplied.

Screenshots in [images](images) are captured from the actual native plugin, including [home](images/prism-home.jpg), [conversation](images/prism-chat.jpg), and [theme settings](images/settings.png).
