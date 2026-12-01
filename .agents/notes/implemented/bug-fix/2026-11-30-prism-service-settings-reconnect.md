# Agent Note: Prism service settings recover across Host restarts and peer windows

Status: implemented

English | [中文](2026-11-30-prism-service-settings-reconnect.zh.md)

## Problem

An open Harness page retains its Prism API token when the Host restarts with a new token. Native settings reconnect through their shared mirror, while translation, wallpaper and suggestion services use separate HTTP requests. Those forms and enabled engines can retain stale values after a restart or another window's save. Reconnecting clients can also reach the bound HTTP port before sibling plugins finish registering routes.

## Decision

The [Prism API client](../../../../packages/client/ui-prism/src/client/runtime/prism-api.ts) refreshes same-origin boot HTML only after an explicit HTTP 401 rejects a nonempty token. A valid changed token permits one retry with the original method and body. An unchanged, missing or invalid token preserves the rejection. Transport failures and other HTTP errors do not replay a possibly committed operation. Cancellation prevents publishing the refreshed token or starting the retry; a delayed refresh cannot replace a token another request already renewed.

The plugin owns a [settings notification channel](../../../../packages/client/ui-prism/src/client/runtime/settings-window-sync.ts) for its complete lifetime. Same-origin windows in one browser storage partition exchange only service names after successful mutations and reconciliation. They read authoritative values themselves. Visible-window focus and native connection reset also invalidate open forms and known enabled engines. The existing form field versions preserve unsaved drafts and pending edits when untouched fields refresh. Superseding refreshes are aborted; disposal closes the channel, removes listeners and aborts owned work. Channel unavailability retains focus/reopen recovery without introducing polling.

[Service revisions](../../../../packages/client/ui-prism/src/host/settings-revision.ts) identify committed configuration independently of caches and in-flight requests. Canonical property ordering preserves the revision across serialization within one Host process. An ephemeral process-owned HMAC key prevents public revisions from becoming offline verifiers for masked endpoint or proxy credentials; Host restart renews revisions and clients read them again. Each settings form supplies `expectedRevision` for saves, imports, media removal and picker requests. A mismatch returns `settings-conflict` with current sanitized values before persistence or native UI. Service owners can deliberately omit the precondition for unconditional mutations. Every supplied invalid precondition, including the empty revision used before hydration, is rejected.

The plugin's mutation queue owns the [revision tracker](../../../../packages/client/ui-prism/src/client/runtime/service-settings-revisions.ts) across panel remounts and injects plain callbacks into each form. It records a revision and peer-update generation at the user gesture or first draft edit. Only confirmed local writes advance queued local submissions; peer refreshes retain the draft's original precondition. Read generations prevent late snapshots from regressing the revision. A conflict updates the baseline for a new explicit action while preserving unsaved text; it never authorizes already queued stale submissions. The tracker keeps constant-sized per-service state rather than accumulated revision history.

Every form mutation carries a fresh UUID. The Host publishes only its last committed UUID alongside the configuration revision, after persistence succeeds; rejection and failed writes retain the previous receipt. Unconditional owner writes without a valid UUID clear attribution. A lost acknowledgement triggers the existing confirming read instead of replay. A receipt matching that uncertain save confirms local succession, including edits queued from a reopened panel; a peer receipt breaks that succession and preserves the stale-write rejection. Receipts are not persisted or accumulated, and arbitrary request text is not echoed as an identifier.

The [Web server](../../../../packages/host/webserver/README.md) binds its port during activation but waits for an available Loader's pending lifecycle tasks before HTTP or upgrade route lookup. Without a Loader it dispatches immediately. Disconnected clients are skipped after the wait, and pending upgrade sockets remain part of server teardown.

The [native layout and lifetime decision](../architecture/2026-11-28-prism-native-layout-and-lifetime.md) continues to own component placement and mutation ordering. The [registration identity decision](2026-11-29-settings-registration-identity.md) continues to own native namespace revision and owner checks. Service invalidation and service revisions do not replace those native checks.

## Alternatives considered

**Reload the page on restart.** Reloading discards open form state and interrupts the resident composer. Reauthentication and selective refresh retain the page and its drafts.

**Retry every failed save.** A lost acknowledgement can follow a committed operation. Restricting retry to a changed credential after explicit authentication rejection avoids replaying uncertain mutations.

**Broadcast configuration values.** Values bypass authoritative reads and can carry private settings. Service-name invalidation keeps configuration and credentials out of peer messages.

**Rebase every draft onto a peer refresh.** This preserves the visible text but silently authorizes overwriting another window's save. A captured precondition and explicit conflict keep the user in control of the retry. Whole-service revisions can reject unrelated edits, but avoid partial profile and credential merges that the form cannot validate independently.

## Consequences

Separate browser profiles, origins and storage partitions do not receive live invalidations; focus or reopening reads the Host instead. Conditional writes reject stale forms even without notifications. Revisions cover the complete configuration of one running service instance, so unrelated concurrent edits can require a retry. Separate Host processes sharing one file are not coordinated.

The [keyless built-browser scenario](../../../../apps/web/tests/prism-settings-recovery.e2e.ts) restarts the real Host on its original origin, checks renewed authentication and durable saves, rejects delayed stale native and Beta mutations, and preserves translation and wallpaper drafts during peer changes. Explicit retries and durable values are recorded alongside the existing lost-acknowledgement snapshots. Host regressions cover conflicts before persistence or picker opening, failed commit revisions and sanitized responses. Native transport and channel tests cover bounded retry, cancellation and terminal cleanup; the Loader composition test holds early HTTP and upgrade requests until sibling routes mount. These checks do not explain the separate intermittent habitat-save failure or establish cross-process arbitration.
