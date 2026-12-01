# DSH Obsidian Prism

English | [中文](README.zh.md)

A community Obsidian Prism adaptation for DeepSeek Harness: optical surfaces, backgrounds, motion, and component polish within the native Harness layout.

**Development status:** active implementation. This repository is not a stable release and does not claim complete visual fidelity or a completed compatibility audit. See [implementation and acceptance](PRISM-PLAN.md) for current evidence and outstanding work.

## Design principles

Harness owns the sidebar, conversation area, composer, workspace controls, permission controls, and Settings. Prism supplies the visual language. The theme settings live in **Harness Settings → Prism**. Defaults preserve the native home and placeholder.

The optional Home Studio dashboard appears above the home composer. Enable it in Settings → Prism → Appearance → Home layout. Close it using its × button; this preference is saved and Settings can restore it. Closing the dashboard preserves the native composer and draft.

<a id="run"></a>

## Run from source

Use Node 24 or a supported Node version from [package.json](package.json), and pnpm 11.7.0.

```sh
pnpm install --frozen-lockfile
pnpm run build
pnpm run dev:mock
```

The mock application runs locally without an API key and uses simulated model responses. It proves local composition and interaction behavior, not real DeepSeek API behavior. For live operation, follow the included [Harness guide](README.harness.md) / [中文](README.harness.zh.md); keep credentials in the local environment and out of source control.

## Verify changes

```sh
pnpm run test:prism:unit
```

This command uses workspace-adjacent temporary fixtures outside any Git checkout on every platform and limits worker concurrency. It covers Prism, native composer integration, module loading, hot reload and browser factory artifacts. The full build checks the integrated workspace. Browser interaction checks, visual comparisons, real-provider checks, and platform validation remain separate requirements.

The active [CI workflow](.github/workflows/prism.yml) builds and runs the focused tests on Windows and Linux. Imported upstream release and moderation workflows are kept as non-executing reference under [.github/upstream-workflows](.github/upstream-workflows/README.md).

## Source layout

- [Theme package](packages/client/ui-prism/README.md): host and browser halves, settings, rendering, and tests.
- [Harness workspace](README.harness.md) / [中文](README.harness.zh.md): included so the adaptation can be built and verified with its actual host.
- [Acceptance plan](PRISM-PLAN.md): requirements and verification status.
- [Continuation record](CONTINUATION.md): task continuity and the user-authorized ninety-turn handoff rule.

## Capabilities and limitations

The imported port includes four palettes, native theme tokens, preboot anti-flash, a pixel whale, context telemetry, model controls, optical effects, optional wallpaper, translation, and workbench enhancements. These modules have different verification status; their presence is not a promise that every path is complete.

Machine translation uses an online Google GTX endpoint; it does not operate offline. Provider quotas stay unavailable without a real provider. Harness owns actual execution permissions. Optional modules load through deferred factories, while resident theme and settings code still load with the plugin.

## Attribution and license

Based on [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism), Copyright (C) 2026 RMvdesi, and the supplied DeepSeek Harness Prism adaptation. This is an independent community project, not an official DeepSeek or Obsidian Prism release.

The Prism adaptation and assembled derivative use [GPL-3.0-only](LICENSE). Preserve [NOTICE](NOTICE), [upstream notices](NOTICE.upstream), and the [theme notices](packages/client/ui-prism/NOTICE). The included Harness source retains its [MIT notice](LICENSE.harness), and vendored components retain their individual licenses. Package publication remains disabled; creating this source repository does not publish any npm package.
