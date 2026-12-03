# Obsidian Prism — Harness plugin

English | [中文](README.zh.md)

This theme installs into an **existing DeepSeek Harness** and contains Host and browser entries plus a configuration patch. It contains no Harness CLI, desktop application, model provider or standalone launcher. The `v0.0.1-rc.1` / `rc.2` ZIP files are standalone application experiments and cannot be installed as plugins.

The `0.0.1-rc.7` package targets Harness `0.2.2-rc.5`. Prism is based on [RMvdesi's Obsidian Prism](https://github.com/RMvdesi/obsidian-prism). This project independently maintains its Harness adaptation.

## Install into the desktop app

Open **Plugins** in the Harness sidebar and enter the absolute path to this plugin's `.tgz`, or its release download URL. The existing Harness CLI can also install it:

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.1-rc.7.tgz"
```

The web application uses its own `web` profile. The native manager determines whether installation needs a page refresh or application restart. Do not run `npm start`; an npm account is not required.

## Settings and updates

Open **Settings → Prism Theme** to manage appearance, motion, fonts, companions and optional modules. Prism also contributes a tab under **Settings → Plugins**, and its release card checks public GitHub releases and installs a newer verified `.tgz` through Harness's native package manager without leaving the settings card. Enabling, disabling and removing the package remain available in the native plugin list. Prism does not switch the entire Harness application.

Appearance controls save Harness's native `light`, `dark` or `system` preference separately from Prism's `host` (default), `obsidian` and `warm` palettes. Workspace settings use the upstream pixel companions and casting stage, with independent switches for four main pets and a group of three miniature crabs, giving 32 combinations. `quad-minis` enables all seven actors.

The release card verifies the candidate tag, exact tarball URL, SHA-256 digest and size before asking the native manager to install it. npm registries can continue to use Harness's native version and Git update paths.

Configuration stays in the current Harness profile's native layer. The existing application continues to manage sessions, credentials, workspaces and other plugins. Multiple enabled global themes can override one another; choose the active theme through the native interface when testing Prism.

## Compatibility

The theme uses native slots, theme tokens, Config Forms and package-local chunks. The context card reads sampled Harness projections and does not infer a percentage without capacity. Missing quotas remain unavailable. This adapter does not reconstruct complete daily usage from historical logs; Studio totals include only Host-published session summaries.

Local services for wallpaper, thought translation, suggestions and file previews require the Web Host's `/prism-api`. Desktop environments without that HTTP service do not guarantee these optional features. Browser acceptance uses an isolated `web` profile of the installed Harness CLI; desktop IPC, genuine model replies and other platforms need separate verification.

## Build

Development uses the parent workspace's dependencies. From the repository root:

```sh
node plugin/build.mjs
cd plugin
npm pack --ignore-scripts
```

The tarball contains only this plugin and its declarations. Source dependencies and the Harness test workspace are not installation dependencies.
