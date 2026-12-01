# Agent Note: Settings namespace registration identity

Status: implemented

English | [中文](2026-11-29-settings-registration-identity.zh.md)

## Problem

A namespace name and numeric revision identify a section only while its owner remains registered. Disposing and reapplying the actual Host Prism owner starts a replacement at revision zero. An old successful response can arrive after the browser observes that replacement; an unobserved replacement can also reach the same revision as the old namespace. Numeric comparison and client request tickets cannot distinguish either case. A permanent revision maximum would reject valid replacement state.

## Decision

The [settings provider](../../../../packages/settings/settings/README.md) creates an opaque, non-persisted UUID for every registration, including after provider restart. Authoritative descriptors and wire views carry `registrationId`. Every wire mutation requires `expectedRegistrationId`, checked at submission, execution at the head of the existing namespace queue, and persistence completion. Owner handles capture the identity automatically. Same-process administrative writes may omit it. Numeric revision fencing remains optional and applies within that identity only.

Removal or replacement reports `SettingsRegistrationConflictError`, mapped to `settings-registration-conflict` with expected/current identities. Numeric conflicts retain their existing error. Registration/removal emits a dedicated directory invalidation, forwarded through the existing Remote allowlist; the shared browser settings plugin refreshes its one describe mirror on that event and on reconnect.

The [native mirror and scope](../../../../packages/client/ui-settings/README.md) accept feedback only for the write origin and the currently observed registration. Mutation answers cannot append a removed namespace or supersede a newer same-registration revision. Queued edits retain their submitted registration; initial writes await hydration. Observing a replacement clears pending revision fences and permits revision zero. A retired scope cannot publish. Prism also retires old-registration optimistic patches and confirms the returned fields before folding feedback. Permission and agent-preset writes verify their selected value; model editor drafts carry the same required identity.

Prism atomic saves await `settingsScope.refresh()` after a rejected, failed or unconfirmed response and before releasing their mutation queue. The shared settings reader remains the sole owner of describe requests. This recovers a durable commit whose acknowledgement and invalidation were both lost, preserving subsequent edits and independently saved fields. The original save still rejects; no failed mutation is automatically replayed. A failed recovery retains the last confirmed view and lets the next explicit edit attempt recovery again.

## Alternatives considered

- A permanent maximum revision rejects valid revision-zero replacements.
- Client read/write tickets order local operations but cannot detect an unobserved Host replacement that reaches the same revision.
- Optional identities on the wire leave an unguarded mutation path. The pre-release API requires all current writers to carry the identity; no legacy fallback is installed.
- Persisting the identity would identify stored data rather than the live registration and would survive the lifetime change it must distinguish.

## Consequences

The wire change requires matching Host/client versions. Identity is concurrency metadata, not an authorization token. Storage already in progress cannot be rolled back when its owner retires: the old caller reports a registration conflict, and any live replacement re-resolves the durable section under its own schema/revision. Invalid replacement data retains its last good resolved value and warns. Provider-level cross-process arbitration remains separate.

Native field writes retain their recovery-read settlement semantics; a resolved setter promise alone does not confirm persistence. Explicit save surfaces verify the response identity and requested fields. Failed or unconfirmed saves remain errors. Invalidation, reconnect and failed-save recovery reads discover unseen external state; a fenced write against an unseen replacement is refused by the Host. Recovery cannot provide cross-window or cross-process write arbitration.

The source-launched regression fixture joins the actual Host Prism owner, SettingsProvider queue, API Proxy, settings plugin, Mirror, Scope and Prism feedback. It covers delayed old success, retired scopes, revision-zero replacement, old/new queued edits, and equal-revision ABA with notifications withheld, asserting no persistence for refused requests. Native provider and API tests cover identity renewal across provider restart, retired owner handles, mid-persist replacement, lifecycle forwarding and required wire fields. Reactive General-row and permission tests pin current values and truthful failures. These checks do not establish the cause of the separate rapid-toggle automation observation; no rollback from that observation is attributed to this defect.
