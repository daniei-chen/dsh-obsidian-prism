# Agent Note: Model selection transport recovery

Status: implemented

English | [中文](2026-12-01-model-selection-transport-recovery.zh.md)

## Problem

The model directory handles Host error responses, but the browser carrier also rejects requests for network, HTTP and decoding failures. A rejection before response handling leaves the directory in `loading` or `selecting`, so the catalog has no error to display and a failed model switch keeps every choice disabled.

## Decision

`ModelDirectory` publishes a transport failure only while the request still owns the relevant operation. A catalog request checks both its catalog generation and selection generation; a refresh begun during selection cannot replace that selection's state. Selection failures check their selection generation. Disposal prevents either kind from publishing. Each failure preserves the previous catalog and confirmed selection, clears busy state through `error`, and rejects with the original error for the existing caller.

The next action stays explicit: Retry reloads the catalog, while another model choice submits a new selection. A successful selection clears the previous toast only when the shared directory is ready, so a stale success cannot erase a newer failure. There is no automatic write retry because a missing acknowledgement does not establish whether the Host committed the selection. The next successful catalog load reconciles the displayed selection with the Host.

## Alternatives considered

**Handle transport errors only in the menu.** The slash command and composer share a directory, and theme controls consume its busy state. A menu-local fix would leave the shared state stuck and give the two entries different behavior.

**Automatically replay the failed selection.** The Host may already have committed it. Replaying could override a newer choice, so retry requires another user action.

## Consequences

The existing error presentation covers Host and transport failures without changing the wire protocol or model routing. Directory regressions cover current, retired, concurrent and disposed requests. The assembled browser scenario injects HTTP failures before the real Host, checks the native menu with Prism enabled and disabled, and verifies that an explicit retry reaches durable default settings while retaining the draft. These checks do not establish cross-process coordination or genuine-provider behavior.
