# DSH Obsidian Prism

English | [中文](README.zh.md)

**A native optical theme for DeepSeek Harness.** Prism adds light, materials, motion, and a pixel whale to the workspace you already use.

[Quick start](#run) · [Cloud development](#cloud) · [What’s inside](#highlights) · [Development status](#development-status) · [Credits](#attribution-and-license)

This independent community project is based on **Obsidian Prism by RMvdesi** and the supplied DeepSeek Harness port. It continues to evolve in this repository, with a focus on the native Harness experience. [Original Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)

![Prism home with the native Harness workspace, composer, horizon glow, and pixel whale](docs/assets/readme/home.png)

*Home preview captured from the local mock application.*

## Highlights

| Feature | What you can do |
| --- | --- |
| **Optical theme** | Choose from four dark and light looks. Tune typography, ambient light, motion, and optional wallpaper in **Settings → Prism**. |
| **Native model controls** | Choose Flash, Pro, or a configured provider in the Harness menu. The reasoning slider fills from blue to violet as effort rises. |
| **Context and usage** | Open the context meter to see used and remaining capacity, cache, and speed. A pixel whale swims gently to the right behind a crest that marks the latest sampled occupancy. Requires a host that declares the context seat; Harness `0.2.2-rc.5` does not, so there the host keeps its own dock meter. |
| **Companions and Home Studio** | Keep the DeepSeek-blue whale, switch to the crab, cat, dragon or companion crew, or open the optional dashboard above the composer. The pets retain upstream click, hold, drag, throw and stacking behavior. |
| **Harness integration** | Keep the familiar sidebar, workspaces, conversation layout, and permission controls. Manage Prism from the native Settings screen. |

| Reasoning effort | Context with the whale |
| --- | --- |
| ![Reasoning effort slider in the native model menu](docs/assets/readme/effort-slider.png) | ![Pixel whale marking 43.6% context occupancy](docs/assets/readme/context-whale.png) |

[Watch the whale swim in the mock application](docs/assets/readme/context-whale-motion.gif)

<a id="run"></a>

## Install into an existing Harness

Download `dsh-obsidian-prism-0.0.1-rc.4.tgz` from [GitHub Releases](https://github.com/daniei-chen/dsh-obsidian-prism/releases) and install it through the existing Harness plugin manager. The external plugin targets Harness `0.2.2-rc.5` and contributes **Settings → Prism Theme**. Its release card checks for and installs verified updates in place through the native plugin manager. [Installation and update instructions](plugin/README.md)

The `rc.1` and `rc.2` ZIP files are standalone application previews. Use the `rc.4` plugin tarball for integration with your existing app. A local file or GitHub tarball installation can install the next verified tarball from the release card; npm version discovery is not available for that source.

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

Read the repository instructions and acceptance plan before editing. The theme code is in `packages/client/ui-prism`, and the browser scenarios and replay snapshots are in `apps/web/tests`. [Repository instructions](AGENTS.md) · [Project handoff](CONTINUATION.md) · [Acceptance plan](PRISM-PLAN.md)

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

This is an actively maintained source preview. The acceptance plan tracks verified features and open work, including broader browser and platform coverage, comparison against the original visuals, and real provider validation. Online thought translation uses Google GTX. Quota information depends on provider data. [Acceptance plan](PRISM-PLAN.md) · [Theme package and configuration](packages/client/ui-prism/README.md)

## Attribution and license

Original design and implementation by RMvdesi, Copyright © 2026. This edition adapts the original theme for DeepSeek Harness and continues independent development here. [Obsidian Prism upstream](https://github.com/RMvdesi/obsidian-prism) · [Original notices](NOTICE.upstream)

The Prism adaptation and assembled derivative are GPL-3.0-only. The included Harness source retains its MIT notice, and vendored components retain their individual licenses. [GPL-3.0-only](LICENSE) · [Project notice](NOTICE) · [Theme notices](packages/client/ui-prism/NOTICE) · [Harness MIT notice](LICENSE.harness)
