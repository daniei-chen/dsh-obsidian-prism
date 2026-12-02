# Agent Note: Show the Prism release channel in native Plugins settings

Status: implemented

English | [中文](2026-12-02-prism-plugin-release-channel.zh.md)

## Problem

An installed Prism user needs a place to identify their version and find the next release from within the app.

## Decision

Prism contributes a Prism Theme tab to the Harness Plugins section through its existing settings slot. The card uses Harness colors and the DeepSeek whale artwork. It shows the Prism release tag alongside the preview channel and provides a direct link to GitHub Releases. The card remains available when the optical theme is disabled. A composition without the Plugins section has nowhere to mount the contribution and can still use the theme.

Prism Theme settings and the Plugins tab share the same card. The displayed tag identifies the Prism release separately from the Harness CLI version. Use [prism-release.ts](../../../../packages/client/ui-prism/src/shared/prism-release.ts) to set the distribution tag. The card requests compatible tarball releases from GitHub on an explicit check and verifies the exact asset name, URL, SHA-256 digest and size.

The Install update action stays on the current card and calls Harness's native `pluginManager.installBundle` with the verified URL, exact package name and version. Harness reports whether the package was applied immediately or needs a restart. The native plugin list continues to own enable, disable and uninstall operations.

## Verification

The [native plugin smoke](../../../../plugin/tests/native-smoke.mjs) installs a tarball into an isolated Harness profile, checks the release card in Prism Theme, opens the Prism Theme tab under native Plugins settings and verifies the compact narrow layout. The [release discovery test](../../../../packages/client/ui-prism/tests/prism-release-update.client.spec.ts) selects the newest valid public tarball and rejects drafts, non-exact URLs and missing digests.

## Alternatives considered

**Open the native plugin details page to update.** That interrupts theme configuration and leaves the user to install the package manually. The native package manager API can perform the same verified installation while the card remains visible.

## Consequences

The card inherits the native tab lifecycle and settings navigation. Installing an update needs network access and space for the package. Harness owns activation and any restart decision. npm version discovery remains separate from GitHub tarball discovery.
