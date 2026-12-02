# Agent Note: Package Prism for an existing Harness

Status: implemented

English | [中文](2026-12-02-prism-external-plugin.zh.md)

## Problem

A theme installed into an existing Harness must use that application's settings, sessions and plugin manager. An assembled Harness distribution cannot meet that installation requirement.

## Decision

The [external package](../../../../plugin/README.md) builds the shared Prism visuals with a Host and Client adapter for Harness `0.2.2-rc.5`. Its patch inserts only the Prism row. Native Config Forms persist preferences, native session projections supply known usage, and the settings card installs verified releases through the native plugin manager without leaving Prism settings. The package version supplies the displayed version.

Browser builds include Schemastery and leave only React, React DOM and the Harness client store in the shared module table. Optional modules register as package-local `client.*.js` chunks and load through `require.async`. The Host exposes the existing theme services but rejects the standalone application's whole-runtime update routes.

## Alternatives considered

**Ship the assembled application.** That creates another application and cannot be installed through the existing Harness plugin manager.

**Serve deferred JavaScript as package assets.** The native asset route accepts images. Package-local chunks use the supported revisioned browser and desktop carriers.

## Consequences

Installation preserves the existing application's ownership of profiles, sessions and credentials. The tarball has no CLI or launcher. Native update options depend on the installation source: file and HTTP tarballs are fixed sources and need the next tarball installed explicitly. npm version discovery requires a separate registry publication. The development workspace remains necessary to build the shared visual modules.
