# Agent Note: Package Prism for an existing Harness

Status: implemented

English | [中文](2026-12-02-prism-external-plugin.zh.md)

## Problem

A theme installed into an existing Harness must use that application's settings, sessions and plugin manager. An assembled Harness distribution cannot meet that installation requirement.

## Decision

Engine assembly explicitly distinguishes the external native host from the embedded client. The external adapter selects the pinned upstream effects and forwards completion activity to the companion rig; the embedded client keeps its own canvas lifecycle and model-panel owner. Browser bundling resolves pinned JavaScript from package sources when the TypeScript declaration build has no emitted JavaScript counterpart, while emitted modules retain precedence. This preserves clean-checkout builds without copying runtime assets into declaration output.

The [external package](../../../../plugin/README.md) builds the shared Prism visuals with a Host and Client adapter for Harness `0.2.2-rc.5`. Its patch inserts only the Prism row. Native Config Forms persist preferences, native session projections supply known usage, and the settings card installs verified releases through the native plugin manager without leaving Prism settings. The package version supplies the displayed version.

Browser builds include Schemastery and leave only React, React DOM and the Harness client store in the shared module table. Optional modules register as package-local `client.*.js` chunks and load through `require.async`. The Host exposes the existing theme services but rejects the standalone application's whole-runtime update routes.

Reversible DOM markers adapt native navigation, menus and transcript presentation without replacing their action owners. The native `input.right` slot reads session samples for speed, cache and context cards; missing context capacity is stated explicitly. Auto review opens the official optional reviewer bundle when it needs enablement, then uses the native permission preset. It does not silently change the user's access mode.

The horizon canvas lives in the persistent main panel. Existing-session navigation retains its pixels, phase clock and resting snapshot through loading gaps. Native conversation fades are omitted; home entry and first-send transitions retain upstream choreography. The companion controller reparents one rig without resetting its actors or towers. Owned accessibility attributes are written only when their values change, preventing mutation-observer feedback.

## Alternatives considered

**Ship the assembled application.** That creates another application and cannot be installed through the existing Harness plugin manager.

**Serve deferred JavaScript as package assets.** The native asset route accepts images. Package-local chunks use the supported revisioned browser and desktop carriers.

## Consequences

Installation preserves the existing application's ownership of profiles, sessions and credentials. The tarball has no CLI or launcher. Local-file and HTTP installations discover later GitHub releases through Prism's release card and install them through the native manager. npm version discovery requires a separate registry publication. The development workspace remains necessary to build the shared visual modules.
