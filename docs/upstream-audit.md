# Upstream implementation audit

English · [简体中文](upstream-audit.zh.md)

This follow-up compares the native plugin with Obsidian Prism **1.0.9-beta.9**,
through `e9c528f54a6511e625d9781b1ab0a2849725ab94`. The last upstream commit
only reorders the changelog. Its configuration still has the same 81 keys as
beta.5; counting those keys did not establish complete behavior parity.

## Confirmed defects corrected in source

| Finding | Correction | Regression evidence |
| --- | --- | --- |
| Host performance subscribed to an Antigravity global DOM bus that the native plugin never supplied. Later animations and class changes could miss tracking; removed nodes could remain referenced. | Inject a private owner-scoped observer into the retained performance/media controllers. Batch structural changes at their original 60/80ms intervals and release subscriptions, pending batches and marks on disable. | `tests/native-host-perf.client.spec.ts`: late insertion, class/attribute changes, detach, disable/re-enable. |
| The media fallback reacted to Lexical DOM edits, while performance streaming relied on a cosmetic choreography attribute. | Ignore pure text and editable-subtree changes; read native running facts independently of optical settings. Track safe collapsed controls and release containment when they gain code content. | Text/editor churn performs no animation/media selector scans; native streaming and collapsed-content regressions. |
| The retained older performance controller lacked the current upstream performance-mode blur rule. | Port that rule with native running/input exemptions and reversible focus/visibility listeners. Native optical owners retain their own lifecycle. | Blur, focus, visibility, mode change and teardown regressions; actual browser paint-state checks. |
| Home Studio showed a quota refresh button wired to a no-op native callback. | Remove the placeholder callback. Render refresh only when an adapter supplies a real provider action; retain the unavailable-data explanation. | `tests/home-quota-capability.client.spec.tsx`: unavailable host and actual callback paths. |

## Portable features still incomplete

| Area | Working native behavior | Remaining upstream behavior |
| --- | --- | --- |
| Sidebar Studio (`sidebarStudio`) | Code/Chat grouping, project membership, separate native sessions and scoped permissions. | Pure/Spark mode-specific enabled custom instructions, bounded editing and the immutable instruction snapshot for each session. See upstream `vendor/sidebar-studio/sidebar-client.js` and `state-machine.mjs`. The native system-instruction lifecycle needs to be integrated explicitly before exposing these controls. |
| Home Studio (`homeLayout`, alias `homeMode`) | Overview/model statistics, workspace scope, ranges, honest unavailable quota state and persistent close. | The upstream compact/expanded two-column layout and remembered expansion state. Host-unavailable quota pools remain a separate data boundary. |

The [coverage ledger](upstream-coverage.json) now marks these **three keys as
partial**, and its test checks that the unresolved list matches the partial
groups. Prior wording saying every portable feature was complete was too broad.
Each existing adapted group describes tested behavior, not a claim that all
Antigravity interactions are reproduced.

## Verification and architecture limits

The native adapter defers feature groups, but it does not reproduce upstream's
per-switch **zero compiled/injected bytes** architecture. Enabling one safety
controller can load a chunk that contains its disabled siblings. Those siblings
remain unmounted; further chunk splitting is a performance opportunity that
requires bundle-size and installed-loading measurements.

The seven [host-specific keys](host-capabilities.md) require Antigravity-only
DLC, Dock, Fiber/Redux or exit-archive contracts. The native plugin also cannot
invent provider quotas, process attribution or absent context capacity. These
are distinct from the portable feature gaps above.

The v0.0.10 release pass did not rerun native desktop, Explorer OLE, endurance
or macOS/Linux acceptance. See [verification](verification.md) for the exact
scope of this follow-up and historical results. Unit/source coverage is not a
cross-device smoothness or defect-free guarantee. Published release tags and
archives are unchanged by this source audit.
