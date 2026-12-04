# Agent Note: Show the Prism release channel in native Plugins settings

Status: implemented

English | [中文](2026-12-02-prism-plugin-release-channel.zh.md)

## Problem

An installed Prism user needs a place to identify their version and find the next release from within the app.

## Decision

Prism contributes a Prism Theme tab to the Harness Plugins section through its existing settings slot. The card uses Harness colors and the DeepSeek whale artwork. It shows the Prism release tag alongside its stable or preview channel and provides a direct link to GitHub Releases. The card remains available when the optical theme is disabled. A composition without the Plugins section has nowhere to mount the contribution and can still use the theme.

Prism Theme settings, the Plugins settings tab and the native plugin bundle detail share the same card. The displayed tag identifies the Prism release separately from the Harness CLI version. Use [prism-release.ts](../../../../packages/client/ui-prism/src/shared/prism-release.ts) to set the distribution tag. Native cards automatically check on entry and offer a manual refresh. Discovery verifies the exact asset name, URL, SHA-256 digest and size. Stable versions compare numerically; prereleases remain below their matching stable version.

The Install update action stays on the current card and calls Harness's native `pluginManager.installBundle` with the verified URL, exact package name and version. Harness reports whether the package was applied immediately or needs a restart. The native plugin list continues to own enable, disable and uninstall operations.

All entry points share one install guard and pending-version state. Reopening a card retains the refresh or restart requirement instead of offering a duplicate install. Profile settings keep their native keys across upgrades.

The package icon and release card reuse the native whale emblem on a transparent background. The bundle detail presents its update section above the README with a local CSS order; native React owners, activation controls, and installation callbacks remain in place. The introduction separates workspace features, installation, updates, and upstream attribution.

## Verification

The [native plugin smoke](../../../../plugin/tests/native-smoke.mjs) installs a tarball into an isolated Harness profile, checks the release card in Prism Theme, opens the Prism Theme tab under native Plugins settings and verifies the compact narrow layout. The [release discovery test](../../../../packages/client/ui-prism/tests/prism-release-update.client.spec.ts) selects the newest valid public tarball and rejects drafts, non-exact URLs and missing digests.

## Alternatives considered

**Require users to install every tarball manually.** The native manager supports URL installation; Prism can discover a verified release and provide the same action from settings and plugin details.

## Consequences

The card inherits the native tab lifecycle and settings navigation. Installing an update needs network access and space for the package. Harness owns activation and any restart decision. npm version discovery remains separate from GitHub tarball discovery.
