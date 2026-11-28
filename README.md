# DSH Prism

English | [中文](README.zh.md)

**DSH Prism** is an open-source local desktop agent studio built on **DeepSeek Harness** (`dsh`), integrating the [`@deepseek-ai/dsh-client-ui-prism`](packages/client/ui-prism/README.md) optical UI and workbench suite (ported from [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) by [@RMvdesi](https://github.com/RMvdesi)), DeepSeek Whale brand adaptation (zero crab/Clawd assets), and an offline `127.0.0.1` local simulation stack for keyless out-of-the-box usage.

> **Non-Affiliation & Local-Only Notice**: Following [`BRAND_GUIDELINES.md`](BRAND_GUIDELINES.md), **DSH Prism** is an independent community distribution built on DeepSeek Harness and is not an official release of DeepSeek AI or `@RMvdesi` / Obsidian Prism. Per repository no-publish constraints, packages remain local-only (`"private": true` on `ui-prism`) with external publishing disabled.

<a id="run"></a>

## Run

### Offline Local Demo (`pnpm run dev:mock`, Keyless)

Run the entire Web UI + Prism Studio + streaming thinking/markdown/tool-call simulation strictly on `127.0.0.1` without an external API key or touching `~/.dsh`:

```sh
pnpm install
pnpm run build
pnpm run dev:mock
```

By default `dev:mock` seeds an isolated `.dsh-mock` home directory, starts an interactive local mock LLM & search server on `127.0.0.1`, and opens the Web UI at `http://127.0.0.1:3080`. Pass `-- --no-open --port 3080 --reset` to customize port or reset mock state. See the [Web UI guide](docs/user/guide/index.md).

<a id="run-from-source"></a>

### Production DeepSeek API (Run from Source)

To run with a live DeepSeek API key from a built workspace:

```sh
pnpm install
pnpm run build
DEEPSEEK_API_KEY=your_api_key pnpm dsh web
```

You can also configure your API key via `.env`, environment variables, or **Settings → Models** inside the Web UI. See the [Providers guide](docs/user/guide/providers.md).

## Prism Studio Highlights (`@deepseek-ai/dsh-client-ui-prism`)

- **4 Core Palettes + Follow Host & 5 Accents**: `Obsidian Dark` (`obsidian`), `Warm Charcoal` (`warm`), `Daylight Crystal` (`crystal`), `Warm Alabaster` (`alabaster`), and `Follow Host` (`host`) with pre-boot anti-flash injection, 5 accents (`follow`, `cobalt`, `iris`, `amber`, `mono`), Smoked Obsidian bevels, and 5-step `CSS.highlights` ink streaming.
- **DeepSeek Whale Brand & `Deepy` Mascot**: DeepSeek Whale refraction emblem and interactive `Deepy` pixel whale companion (`whale` / `off`, zero crab/Clawd assets).
- **Shaders, Telemetry & Model Controls**: Home Studio dashboard (`Overview`, `Models`, `Quotas`), WebGL2/2D ASCII Matrix Ripple (`0fps` idle sleep), 32% Horizon Aura, 512K Physical Water Vial HUD, Model Glyphs, Cut-Crystal bar, Effort Slider, and `420ms` long-press 3D Periodic Model Picker.
- **Workbench, Gateway & 9-Language I18n**: `/btw` context menu (`Shift+Right-Click` native), Inline Diff, Omni URL/file side-pane viewer, Thought Translator, Ghost Suggester, Wallpaper & Sidebar Chat Studio Betas (`off` by default), 4-tier damped-spring Motion Engine + 21 animated icons, 54-key schema + sanitized JSON backup, and 9 UI locales + host `zh-CN` localizer.

See [`packages/client/ui-prism/README.md`](packages/client/ui-prism/README.md) for full configuration details.

## Documentation & Governance

- **Plugin Documentation**: [`packages/client/ui-prism/README.md`](packages/client/ui-prism/README.md)
- **Development & Architecture**: [Development guide](docs/development.md), [Architecture documentation](docs/architecture.md), and [AGENTS.md](AGENTS.md)
- **Security & Releases**: [`SECURITY.md`](SECURITY.md) and [`CHANGELOG.md`](CHANGELOG.md)
- **Contributing & Brand Guidelines**: [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`BRAND_GUIDELINES.md`](BRAND_GUIDELINES.md)

## Licensing & Attribution

- **Dual-License Structure**: The DeepSeek Harness host, CLI, and workspace packages are licensed under [`MIT`](LICENSE), while [`@deepseek-ai/dsh-client-ui-prism`](packages/client/ui-prism/README.md) is licensed under [`GPL-3.0-only`](packages/client/ui-prism/LICENSE) with Section 7 attribution in [`packages/client/ui-prism/NOTICE`](packages/client/ui-prism/NOTICE).
- **Notices**: See [`NOTICE`](NOTICE) for repository-wide attribution and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for workspace third-party dependency licenses.
