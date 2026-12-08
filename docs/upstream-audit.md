# Upstream implementation audit

English · [简体中文](upstream-audit.zh.md)

This follow-up compares the native plugin with Obsidian Prism **1.0.9-beta.10**,
through `6a8919dd41ee5db907692d79cbf7094f18787456`. The December 8 review covers
the 20 commits after the previous beta.9 audit at
`e9c528f54a6511e625d9781b1ab0a2849725ab94`. Its configuration still has the
same 81 keys as beta.5; counting those keys does not establish complete behavior parity.

## Beta.10 follow-up

| Area | Native implementation | Verification |
| --- | --- | --- |
| Middle-button autoscroll | A controller acts only on the active native message scrollport. It supports hold and cruise, a deadzone, bounded speed and cancellation on route changes, blur, input, detach or disable. Links, editors and nested horizontal scrolling retain native input. Idle does not allocate a frame loop or observer. | 52 focused regressions plus trusted mouse/key actions against an installed 1,800-line native conversation; actual link opening and route/home cancellation. |
| Optical continuity | Port beta.10 balanced/quality low-rate aura idle, caret Y invalidation, composer geometry invalidation and the lower rim reflection. Native approval/status/tail controls receive reversible bottom lighting; the light model popup uses native radius tokens. | Installed Canvas/WebGL draw observations, mode/blur/motion-off/disable/re-enable checks, and focused geometry/reflection tests. Draw-call rates are not hardware FPS. |
| Warm translation cache | Cached thought/tool/title text can hydrate in the observer microtask, within a bounded batch. Native source text, disclosure SVG and event ownership remain intact; source/relevance checks reject stale nodes. Host LRUs are bounded and invalidated by configuration epoch. | Client/Host translation regressions cover cache separation, late tasks, configuration changes, disable and stale-source rejection. Installed native disclosure/cache acceptance is recorded separately in [verification](verification.md). |
| Initial Chat permissions and tool identity | Confirm Pure read-only and Spark's frozen native sandbox preference before admitting a new Chat. Persist and flush a native receipt; later user permission changes survive restart. An own-scope tool replacement cannot borrow an inherited tool's granted name. | 34 actual native model/tool scenarios, permission receipts, restart and file confinement. Both direct and PTC scope replacement attempts are refused while Code executes the same fixture. |
| Native sidebar and storage | Add exact guide-entry hide/restore, an optional navigation popover for existing real native tabs, and authenticated on-demand current-session-file statistics. These preserve the native tab/resource owners and use only public persistence metadata. | Components and actual HTTP route checks; dedicated installed-host terminal/navigation, size comparison and no-polling acceptance. Scope and native contracts are described in [host boundaries](host-capabilities.md). |
| Settings input | Strip a leading BOM before upstream JSON parsing. Add native mappings for `hiddenDockTabs`, `sidePanelVerticalTabs` and `storageGuard`, with safe defaults and exact native identities. | Schema/import regressions and the 81-key coverage ledger; arbitrary or ambiguous bare guide IDs are rejected. |

Upstream Antigravity cascade RPC, WGC, archive and git-remote changes are reviewed
against native contracts rather than copied as browser stubs. The sections below
retain the earlier follow-up findings and their separate verification scope.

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
| Chat discovery and MCP boundary | Exclude standard native delegation/team/skill/workflow/plugin-manager tools, Pure commands, new skill catalogs and explicit skill injections. Persist exact MCP instruction/resource server grants, filter attributed server sections, and guard resource `server` arguments. Reject explicit sandbox escalation without changing native permissions. | Three real local Streamable HTTP MCP connections, allowed tool/resource results and denied cross-server network dispatch; ambiguous `__` names and a legal `run_code` server identity, policy freezing/restart, native file operations and actual Node PTC nested calls. Code retains native skills, tools and server context. |
| Home Studio (`homeLayout`, alias `homeMode`) | Retain upstream `home-studio-expand.js` animation via a private CommonJS export. Remember compact/expanded state, use real responsive columns and honor motion-off. Suppress the separate classic greeting while the Studio card is mounted; screenshot inspection caught it overlapping the controls. | Native desktop and 390px layout/overflow, reload/collapse persistence, pointer ownership and quota reachability, plus component storage/tab checks. Unknown quota pools remain explicit. |
| Native adaptation loading | Replace the combined safety payload with a small coordinator and independent focus, performance/media, context-guard and prompt-enhancer chunks. Cancel activation on disable/unload and retain latest settings during loading. | A cold installed page with only performance enabled requests only the coordinator and performance chunk. The other three appear after activation; real editor enhance/restore and full disable cleanup still work. Unit tests cover late loads, failure/retry and destruction. |

## Remaining Sidebar Studio policies

The native mapping now covers standard delegation/customization exclusions,
attributed MCP instruction/resource isolation and actual PTC nested execution.
The remaining gaps have concrete native boundaries:

- Global plugin/hook activation cannot be disabled for one Chat through the
  reviewed registry and presentation APIs. Standard skill/workflow entry points
  and new skill injections are blocked, but this does not unload arbitrary
  plugin callbacks or infer custom delegation aliases from tool names.
- MCP transport configuration stays with the native manager; the theme never
  clones server credentials. Chat limits exact native tool and resource identities.
- The installed registry has no built-in image-generation provider. Native MCP
  image projection and attachment persistence do exist for explicitly granted
  provider tools; this does not supply a built-in image service.
- Initial Pure/Spark file permissions now map to public native Session policy
  and durable receipts. This is not an independent operating-system sandbox;
  later user changes remain authoritative. Older sessions without a snapshot
  are not retrofitted.

Explicitly selected Spark commands and third-party tools retain native behavior.
Tool filtering is not an OS sandbox. Local Node PTC execution uses the native
read-only preset; the Windows runtime reports partial sandbox enforcement.
This machine's inherited workspace ACL rejects the host's writable process grant.
Native file-tool reads, in-workspace writes
and denied outside writes are separately covered. No OS ACL is changed by the
test harness to bypass that limitation.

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

Four [host-specific keys](host-capabilities.md) still require unconverted DLC
assets, pinned iframe Dock behavior or an awaitable exit-archive transaction.
Three formerly unsupported keys now have scoped native mappings; vertical tab
navigation and storage statistics remain partial relative to upstream. The
native plugin also cannot invent provider quotas, process attribution or absent
context capacity. The ledger retains three partial keys and `completeParity: false`.

The v0.0.10 release pass did not rerun native desktop, Explorer OLE, endurance
or macOS/Linux acceptance. See [verification](verification.md) for the exact
scope of this follow-up and historical results. Unit/source coverage is not a
cross-device smoothness or defect-free guarantee. Published release tags and
archives are unchanged by this source audit.
