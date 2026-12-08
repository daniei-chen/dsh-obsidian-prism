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

## December 8 Studio and loading follow-up

| Area | Source change | Runtime evidence |
| --- | --- | --- |
| Sidebar Studio instructions | Independent enabled Pure/Spark editors, upstream 8,000-character sanitizer and a persisted immutable snapshot before each fresh native session. A native `systemPrompt.section` selects only that session's snapshot and preserves literal template braces. Existing projects migrate to Pure with instructions disabled. | Seven actual model requests to a local Messages fixture verify first-use instructions, policy edits, complete host restart, new Pure/Spark sessions, disabled instructions and an ordinary Code session. |
| Sidebar Studio tools | Independent web, Spark file/current-session schedule and rule-retention switches, Pure zero-tools and exact-name extra/MCP selections. Freeze these alongside instructions before native creation; mask inherited declarations and guard execution, including direct scope registrations. Block scheduled destinations that would create an unsnapshotted Session. | Actual native model declarations and tool-result continuations, allowed body logs, refused hallucinated/scope-local calls, rule-context admission, policy edits, complete Host restart and Code isolation. See [Chat policies](chat-policies.md) for the exact mappings and limits. |
| Home Studio (`homeLayout`, alias `homeMode`) | Retain upstream `home-studio-expand.js` animation via a private CommonJS export. Remember compact/expanded state, use real responsive columns and honor motion-off. Suppress the separate classic greeting while the Studio card is mounted; screenshot inspection caught it overlapping the controls. | Native desktop and 390px layout/overflow, reload/collapse persistence, pointer ownership and quota reachability, plus component storage/tab checks. Unknown quota pools remain explicit. |
| Native adaptation loading | Replace the combined safety payload with a small coordinator and independent focus, performance/media, context-guard and prompt-enhancer chunks. Cancel activation on disable/unload and retain latest settings during loading. | A cold installed page with only performance enabled requests only the coordinator and performance chunk. The other three appear after activation; real editor enhance/restore and full disable cleanup still work. Unit tests cover late loads, failure/retry and destruction. |

## Remaining Sidebar Studio policies

The native tool mapping now covers the portable switches above. It is narrower
than upstream's full `customizationDiscoveryConfig`: native exact tool names do
not reproduce plugin-wide hook/skill/workflow discovery or MCP server
configuration and instruction isolation. Delegation policy, image generation
and a separate Spark sandbox switch also remain incomplete. Explicitly selected
extra tools retain their native behavior; tool-name filtering is not an OS
sandbox. Native PTC transport remains host-owned, with nested calls checked by
the execution guard. Its runtime path is not covered by the deterministic native
fixture.

Harness intentionally exempts direct agent-scope tools from declaration masks.
Such names can remain model-visible even when the execution guard rejects them.
The [coverage ledger](upstream-coverage.json) therefore keeps **sidebarStudio
partial**, with `completeParity: false`. Native complete-prompt presets remain
authoritative and can suppress additional prompt sections by host design. See
[Chat policies](chat-policies.md) for exact defaults and migration behavior.

## Verification and architecture limits

The package now has fourteen deferred chunks. The four native safety/runtime
switches load independently. This does not establish upstream's universal
**zero compiled/injected bytes** architecture: the main client still includes
settings and Home UI, and a previously loaded module stays cached after disable.
Download size is not a measured startup-time or frame-rate result.

The seven [host-specific keys](host-capabilities.md) require Antigravity-only
DLC, Dock, Fiber/Redux or exit-archive contracts. The native plugin also cannot
invent provider quotas, process attribution or absent context capacity. These
are distinct from the portable feature gaps above.

The v0.0.10 release pass did not rerun native desktop, Explorer OLE, endurance
or macOS/Linux acceptance. See [verification](verification.md) for the exact
scope of this follow-up and historical results. Unit/source coverage is not a
cross-device smoothness or defect-free guarantee. Published release tags and
archives are unchanged by this source audit.
