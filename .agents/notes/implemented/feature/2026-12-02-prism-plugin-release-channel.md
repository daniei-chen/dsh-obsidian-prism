# Agent Note: Show the Prism release channel in native Plugins settings

Status: implemented

English | [中文](2026-12-02-prism-plugin-release-channel.zh.md)

## Problem

An installed Prism user needs a place to identify their version and find the next release from within the app.

## Decision

Prism contributes an Obsidian Prism tab to the Harness Plugins section through its existing settings slot. The card uses Harness colors and the theme's pixel whale. It shows the Prism release tag alongside the preview channel and provides a direct link to GitHub Releases. The card remains available when the optical theme is disabled. A composition without the Plugins section has nowhere to mount the contribution and can still use the theme.

Prism Theme settings and the Plugins tab share the same card. The displayed tag identifies the Prism release separately from the Harness CLI version. Use [prism-release.ts](../../../../packages/client/ui-prism/src/shared/prism-release.ts) to set the distribution tag. The card requests compatible releases from GitHub on an explicit check. A managed ZIP installation offers an Install update action. Source checkouts and unmanaged installations offer the matching ZIP download.

The authenticated local Host verifies the downloaded ZIP against GitHub's SHA-256 and installs the bundled dependencies into a separate directory. It selects the new version only after its CLI starts successfully. The [launcher](../../../../scripts/release/launch-prism-preview.mjs) reads the selection and starts it with the same profile and agent data directories on the next launch. The original install remains available with `npm start -- --base-install`.

## Verification

The [native settings replay](../../../../apps/web/tests/prism-settings-recovery.e2e.ts) opens the Plugins and Prism Theme pages in the built Harness, verifies the compact card and checks the two explicit update actions against a mock Host reply. The [installer test](../../../../packages/client/ui-prism/tests/prism-release-update.client.spec.ts) rejects a mismatched digest and drives a real local npm install with a fixture release and launcher.

## Alternatives considered

**Put the release link only in Prism's theme settings.** That would hide the download path from someone looking for the installed plugin in the native Plugins section.

## Consequences

The card inherits the native tab lifecycle and settings navigation. Installing an update needs network access and disk space for the second install. The running Harness continues until the user restarts it.
