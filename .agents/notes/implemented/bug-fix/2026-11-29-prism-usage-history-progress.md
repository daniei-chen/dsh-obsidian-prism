# Agent Note: Complete Prism usage history and projection progress

Status: implemented

English | [中文](2026-11-29-prism-usage-history-progress.zh.md)

## Problem

The native session-list timestamp records human-prompt recency. It cannot identify later model calls within that turn. History is paginated by message boundaries, so one 200-message page cannot replace a full-session token total. A detailed but truncated cache can otherwise suppress future reads indefinitely.

## Decision

The [usage collector](../../../../packages/client/ui-prism/src/client/runtime/usage-collector.ts) compares native projection sequences with the last complete history sequence stored in each rollup. It reads backwards through `beforeSeq` pages to the beginning or that checkpoint, merging only newer events. A complete read publishes its total and checkpoint together; a failed, cancelled or non-advancing page leaves the previous baseline intact. A subsequent refresh retries the missing work. Summary-only and legacy records have no checkpoint and require a full read.

Session notifications during an in-flight refresh coalesce into one follow-up pass. Disabling clears that pending work and aborts every page through the refresh's existing signal. The 30-session, 90-day selection and three-worker limits remain. Eligible sessions rotate by least recent read attempt, with recency breaking ties; failed reads and lagging or absent list watermarks cannot monopolize later passes. Attempt ordering is local to the collector and discarded when a successful list removes a session from the eligible set. Failed or malformed lists preserve that ordering, cached usage and the last successful refresh time. The collector retains only usage samples and model-route records from fetched pages, then folds them in chronological order; it does not retain conversation text, tool payloads or request prompts.

Usage chunks and final messages follow the native token meter's last-sample-wins rule for each turn/step, including retries and zero-valued replacements. The rollup retains the latest counted sample and logged model route with its versioned checkpoint. Replacement removes the previous sample's day/hour/model contribution before adding the new one. Missing final usage leaves the earlier sample intact. Final-message source identifies its model; chunk-only samples use the logged request route, or `unknown` when no route is available.

Persisted prefixes are unverified at collector startup. Native `connection/reset` invalidates verified prefixes, aborts old reads and refreshes only an already active collector; it does not activate saved opt-outs. A lower authoritative history tail also discards the incremental base. A lower list watermark prompts a history read but does not itself prove rollback, because cold list projections may lag. Rebuilding after startup or reconnection handles rollback followed by sequence reuse.

## Alternatives considered

**Use the latest human-prompt timestamp.** It does not change between model calls within a turn and therefore cannot establish freshness.

**Replace full totals with the newest page.** This omits earlier tokens, dates and models. Marking that result detailed also preserves the truncation in storage.

**Read every page on every refresh.** Persisting a complete sequence allows subsequent passes to stop at the prior checkpoint and avoids repeated whole-log reads.

## Consequences

Initial reads of long selected sessions and revalidation after reconnect require multiple requests. An interrupted read keeps cached or summary-only figures until retry, and does not represent partial history as a complete total. A replacement uses its own event time, so a final sample after midnight moves the contribution to the final date. Positive-usage call counts represent distinct reported steps, not separate retry attempts. Quotas still require an explicit provider.

The keyless [Loader fixture](../../../../packages/client/ui-prism/tests/fixtures/usage-history.cordis.yml) joins native sessions, token and statistics projections, API pagination and the production collector. It pins 101 turns across two pages, a second model call at unchanged prompt recency, failed-request usage and retry settlement against the native token total. Source tests cover overlap, persisted samples, route attribution, zero settlement, midnight replacement, rollback, reconnection, partial failure, cancellation, non-advancing cursors and coalesced notifications. Queue regressions cover 31 sessions with lagging or absent watermarks, 62 sessions with 30 persistently failed histories, and failed/malformed lists between successful passes. These checks do not establish genuine-provider or sustained-browser acceptance.
