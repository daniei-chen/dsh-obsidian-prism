# Agent Note: Show the Prism release channel in native Plugins settings

Status: implemented

English | [中文](2026-12-02-prism-plugin-release-channel.zh.md)

## Decision

Prism contributes an Obsidian Prism tab to the Harness Plugins section through its existing settings slot. The card uses Harness colors and the theme's pixel whale. It shows the Prism release tag alongside the preview channel and provides a direct link to GitHub Releases. The card remains available when the optical theme is disabled. A composition without the Plugins section has nowhere to mount the contribution and can still use the theme.

Users install updates explicitly from GitHub. The tab renders local metadata, so viewing it requires no network access and does not launch an installer. The displayed tag identifies the Prism release separately from the Harness CLI version shared by the packed dependencies. Update the tag in [PrismPluginTab.tsx](../../../../packages/client/ui-prism/src/client/ui/PrismPluginTab.tsx) when preparing a new distribution.

## Verification

The [native settings replay](../../../../apps/web/tests/prism-settings-recovery.e2e.ts) opens the plugin tab through the built Harness composition, checks the release destination, verifies the card fits a compact viewport, and checks that the composer retains its draft when Settings closes.
