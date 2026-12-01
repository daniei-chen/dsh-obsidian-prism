# Agent Note: Deepy animation cadence under streaming and keyboard activation

Status: implemented

English | [中文](2026-11-29-deepy-animation-cadence.zh.md)

## Problem

Native SessionFace notifications can arrive faster than the mascot's animation interval. Replacing a pending tick on each notification prevents animated poses from advancing throughout sustained streaming. Keyboard activation after idle doze starts a reaction without restarting the stopped animation cycle, leaving the reaction static and preventing subsequent dozing.

## Decision

The mascot retains an existing scheduled tick across state reconciliation. A tick clears its own handle before advancing the frame and scheduling its successor. Reaction entry requests that same cycle, allowing keyboard activation to resume from idle doze without delaying a pending tick. Motion-off, hidden, unmounted and disposed lifetimes keep their explicit cancellation paths.

## Alternatives considered

**Paint every native notification.** Rejected because stream frequency would dictate animation cadence and add duplicate work.

**Restart the cycle only in the keyboard handler.** Rejected because reaction entry also serves the settings preview and other user gestures; the cycle belongs to the reaction rather than one input method.

## Consequences

Text and reasoning streams advance animation independently of notification frequency. Keyboard reactions resume animation and return to inactivity sleep. Reduced-motion reactions remain static, and disposal leaves no scheduled timers. Native pose priority and composer geometry are unchanged.

## Verification

Four initially failing regressions exercise text and reasoning updates every 20 milliseconds for two seconds, and Enter/Space activation after idle doze. They observe actual canvas paint calls, return to sleep and timer release. The focused native-state and mascot suites pass 21 tests. Assembled browser evidence and broader acceptance belong in the [acceptance record](../../../../PRISM-PLAN.md).
