<div align="center">

# DSH Obsidian Prism

English | [中文](README.zh.md)

**Horizon light, pixel companions, and a native conversation layout for DeepSeek Harness.**

[Download v0.0.1](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.1) · [Install](#run) · [Highlights](#highlights) · [Run from source](#run-from-source)

**v0.0.1 · Harness plugin · GPL-3.0-only**

</div>

![Prism home showing the centered title, pixel companions, and bottom horizon light](docs/assets/readme/prism-home.jpg)

*Captured in DeepSeek Harness with an isolated local demo profile.*

## Highlights

| | In Harness |
| --- | --- |
| **Light and companions** | New conversations have a glyph ripple and horizon glow. Sent messages use a softer glow. Companions keep their positions and stacks when you switch conversations. |
| **Conversation layout** | Read on white beside a neutral project sidebar. Use the round markers to jump between turns and the top-right menu to open the trace or statistics. |
| **Models and usage** | Open model selection to see the current provider’s models and reasoning level. Inspect generation speed, cache hits, and context usage from the composer. |
| **Native tools** | Harness manages projects, access modes, and the right-side tools. Select Auto review from the composer when the native reviewer is enabled. |

![Prism conversation showing project navigation, turn markers, and inline usage](docs/assets/readme/prism-chat.jpg)

| Models and reasoning | Clear usage details | Compact native actions |
| :---: | :---: | :---: |
| ![Current-provider model list and reasoning slider](docs/assets/readme/prism-models.jpg) | ![Cache hit rate with recorded token counts](docs/assets/readme/prism-cache.jpg) | ![White, localized add menu](docs/assets/readme/prism-add.jpg) |

<a id="run"></a>

## Install and update

1. In **Plugins → Add Plugin**, enter the release `.tgz` URL or choose a downloaded copy. The verified host version is Harness `0.2.2-rc.5`. [Download the plugin](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.1/dsh-obsidian-prism-0.0.1.tgz)
2. Enable **Prism Theme** and open **Settings → Prism Theme** to adjust color, motion, and companions.
3. Open **Plugins → Prism Theme** or **Settings → Prism Theme** to check for updates. When a release is available, choose **Install update** to upgrade in place. [Installation and compatibility](plugin/README.md)

<a id="run-from-source"></a>

## Run from source

Use Node.js 24 or a version supported by the workspace and pnpm 11.7.0. [Workspace requirements](package.json)

```sh
git clone https://github.com/daniei-chen/dsh-obsidian-prism.git
cd dsh-obsidian-prism
pnpm install --frozen-lockfile
pnpm run build
pnpm run dev:mock
```

The mock application serves at `http://127.0.0.1:3080` by default and uses simulated responses without an API key. For real provider setup, see the [Harness guide](README.harness.md) / [中文](README.harness.zh.md).

Open **Settings → Prism** to configure the theme. [Settings preview](docs/assets/readme/settings.png) Use the composer’s model button to open the Harness catalog. Turn on **Studio** in **Appearance → Home layout** to try the dashboard, and use its **×** button to close it.

<a id="cloud"></a>

## Develop in the cloud

Open this repository at `main` in your cloud workspace. If the workspace starts without a checkout, use the clone step above. From the repository root, run the same frozen install and build. Start the mock app with `pnpm run dev:mock --port 3080 --no-open`, then open `http://127.0.0.1:3080` in the cloud workspace’s browser or forward port `3080` privately. The mock server listens on the workspace’s loopback interface and stores its state in `.dsh-mock/`.

Read the repository instructions and Prism status before editing. The theme code is in `packages/client/ui-prism`, and the browser scenarios and replay snapshots are in `apps/web/tests`. [Repository instructions](AGENTS.md) · [Prism status](PRISM-STATUS.zh.md)

## Verify changes

```sh
pnpm run test:prism:unit
```

The focused suite covers the plugin, native composer integration, module loading, and browser factory artifacts. After building, install Chromium and replay the main Prism browser scenarios. These use a local mock provider and default to read-only snapshot comparison.

```sh
pnpm --filter @deepseek-ai/dsh-web-frontend exec playwright install chromium
pnpm run test:prism:unit --config vitest.web.config.ts apps/web/tests/prism-upstream-parity.e2e.ts apps/web/tests/prism-native-light-reference.e2e.ts apps/web/tests/prism-native-layout.e2e.ts
```

To use an installed Chromium, set `DSH_E2E_BROWSER_EXECUTABLE` to its executable path and skip the browser download. If the test runner rejects its temporary path, set `PRISM_TEST_TMP` to a writable directory outside any Git checkout. Rebuild before replaying changes to the app. GitHub Actions runs the build, focused tests, browser replays, and repository coverage on Windows and Linux. Linux also runs the keyless snapshots, lint, and package hygiene. [Prism integration checks](https://github.com/daniei-chen/dsh-obsidian-prism/actions/workflows/prism.yml)

Run `pnpm run test:prism:zoom` against the built app to check keyboard focus, context readouts, and card placement at 200% browser zoom. Set `PRISM_NATIVE_BROWSER_HEADED=1` to open a window and `PRISM_NATIVE_CHROMIUM_PATH` to use a Chromium build that supports unpacked extensions. Captures and measurements go to `.artifacts/prism-native-context-zoom/`.

To verify a packed build, follow the pack steps in the [retained Harness workflow](.github/upstream-workflows/release.yml), then run `pnpm run release:verify-packed-install --family dsh --from dist/npm --from dist/npm-vendor --from dist/npm-landlock --web-smoke`. This installs the tarballs into a temporary consumer and opens the installed web profile in Chromium. It exercises native Prism settings, the Flash model menu and a mock reply from a loopback server. Add `--screenshot <path>` to save a capture.

## Development status

GitHub Releases distributes the plugin, and this checkout contains the development workspace. [Prism status](PRISM-STATUS.zh.md) records verification commands, release details and host boundaries. Online thought translation uses Google GTX. Quota information depends on provider data. [Theme package and configuration](packages/client/ui-prism/README.md)

## Attribution and license

This is an independently maintained adaptation of **RMvdesi’s Obsidian Prism** for **DeepSeek Harness**. It is not an official release of either upstream project.

| Project | Relationship |
| --- | --- |
| [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) | Original design, optical effects, pixel artwork, and companion rig. Copyright © 2026 RMvdesi, GPL-3.0-only. Pinned upstream revisions and adaptation notices are recorded in [NOTICE](NOTICE). |
| DeepSeek Harness | Native application, plugin APIs, models, projects, permissions, and tools. The retained development workspace follows its [MIT notice](LICENSE.harness) and [upstream guide](README.harness.md). The downloadable Prism plugin runs inside an existing Harness installation. |
| DSH Obsidian Prism | Harness adapters, conversation layout, persistent effects and companions, native statistics, and the GitHub update channel maintained in this repository. |

The Prism adaptation and assembled derivative are GPL-3.0-only. Individual upstream components retain their notices. [License](LICENSE) · [Original notices](NOTICE.upstream) · [Theme notices](packages/client/ui-prism/NOTICE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
