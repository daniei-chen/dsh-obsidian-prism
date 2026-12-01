# Agent Note: Prism installed web check

Status: implemented

English | [中文](2026-12-02-prism-installed-web-check.zh.md)

## Problem

A tarball content check and an installed CLI version check can pass while the installed Web profile fails to load a theme asset or send a turn.

## Decision

The [packed install verifier](../../../../scripts/release/verify-packed-install.ts) optionally opens the installed Web profile in Chromium. The loopback mock keeps replies deterministic while the isolated installation exercises the packaged CLI, profile and theme. The verifier opens a temporary workspace, visits Prism settings, checks the native Flash menu and waits for the mock reply in the transcript. On Windows the pack and install commands use shell-free package manager entry points.

## Consequences

The command can save a screenshot for review. The browser and Host stop before cleanup of the temporary install. Provider and publication checks have separate entries in the [acceptance record](../../../../PRISM-PLAN.md).

## Alternatives considered

Loading a theme tarball into a built workspace would reuse the workspace's application and dependencies. The independent install exercises the same packaged profile a consumer launches.
