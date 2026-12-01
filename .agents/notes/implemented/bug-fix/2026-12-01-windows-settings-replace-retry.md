# Agent Note: Retry transient Windows file replacements

Status: implemented

English | [中文](2026-12-01-windows-settings-replace-retry.zh.md)

## Problem

Rapid Prism habitat changes on Windows can return a settings save error when `rename` of the prepared settings file fails with `EPERM`. A Windows file handle without delete sharing can temporarily deny replacement of the destination.

## Decision

The atomic writer retries the same prepared file on Windows after `EPERM` or `EBUSY` with a bounded backoff. The existing writer holds its lock until replacement or rejection. The destination changes only through the successful rename. Other errors surface immediately. When the retries run out, the writer discards the temporary file and propagates the filesystem failure so settings can retain their last confirmed value.

## Alternatives considered

Repeating the settings request in the UI would add another revisioned mutation and could replay it after the user makes a newer change. Retrying the prepared rename preserves the existing transaction and its revision guard.

## Consequences

The retry schedule adds at most 300 ms of sleep to a write. The unit regression injects a transient rename failure and verifies that the original staged file commits. Persistent and unrelated errors retain the old destination and remove the prepared file.
