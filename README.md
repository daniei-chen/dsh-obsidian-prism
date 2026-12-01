# DSH Obsidian Prism

English | [中文](README.zh.md)

**A native optical theme for DeepSeek Harness.** Prism adds light, materials, motion, and a pixel whale to the workspace you already use.

[Quick start](#run) · [What’s inside](#highlights) · [Development status](#development-status) · [Credits](#attribution-and-license)

This independent community project is based on **Obsidian Prism by RMvdesi** and the supplied DeepSeek Harness port. It continues to evolve in this repository, with a focus on the native Harness experience. [Original Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)

![Prism home with the native Harness workspace, composer, horizon glow, and pixel whale](docs/assets/readme/home.png)

*Home preview captured from the local mock application.*

## Highlights

| Feature | What you can do |
| --- | --- |
| **Optical theme** | Choose from four dark and light looks. Tune typography, ambient light, motion, and optional wallpaper in **Settings → Prism**. |
| **Native model controls** | Explore the live catalog in a flat 2D picker or optional 3D keyboard. Adjust reasoning effort in the model menu, where the slider fills from blue to violet as effort rises. [Slider preview](docs/assets/readme/effort-slider.png) |
| **Context and usage** | Open the context meter beside the composer to see available usage, cache, and capacity data. |
| **Pixel whale and Home Studio** | Add a habitat for the whale or open the optional dashboard above the composer. Close it to return to the classic home with your draft intact. |
| **Harness integration** | Keep the familiar sidebar, workspaces, conversation layout, and permission controls. Manage Prism from the native Settings screen. |

| 3D model picker | Prism settings |
| --- | --- |
| ![Prism 3D model picker with illuminated keycaps](docs/assets/readme/model-picker.png) | ![Prism controls inside native Harness Settings](docs/assets/readme/settings.png) |

<a id="run"></a>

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

Open **Settings → Prism** to configure the theme. Press `Alt+M` or long-press the model trigger to open the model picker. Turn on **Studio** in **Appearance → Home layout** to try the dashboard, and use its **×** button to close it.

## Verify changes

```sh
pnpm run test:prism:unit
```

The focused suite covers the plugin, native composer integration, module loading, and browser factory artifacts. The repository includes a template for running the build and focused suite on Windows and Linux. GitHub Actions activation requires workflow write permission. [CI template](.github/upstream-workflows/prism-integration.example.yml)

## Development status

This is an actively maintained source preview. The acceptance plan tracks verified features and open work, including broader browser and platform coverage, comparison against the original visuals, and real provider validation. Online thought translation uses Google GTX. Quota information depends on provider data. [Acceptance plan](PRISM-PLAN.md) · [Theme package and configuration](packages/client/ui-prism/README.md)

## Attribution and license

Original design and implementation by RMvdesi, Copyright © 2026. This edition adapts the original theme for DeepSeek Harness and continues independent development here. [Obsidian Prism upstream](https://github.com/RMvdesi/obsidian-prism) · [Original notices](NOTICE.upstream)

The Prism adaptation and assembled derivative are GPL-3.0-only. The included Harness source retains its MIT notice, and vendored components retain their individual licenses. [GPL-3.0-only](LICENSE) · [Project notice](NOTICE) · [Theme notices](packages/client/ui-prism/NOTICE) · [Harness MIT notice](LICENSE.harness)
