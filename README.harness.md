# DSH Prism

English | [中文](README.harness.zh.md)

**DSH Prism** adapts the [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) theme by [@RMvdesi](https://github.com/RMvdesi) to the native **DeepSeek Harness** (`dsh`) Web workspace. The [`theme package`](packages/client/ui-prism/README.md) supplies optical materials, colors, motion and a whale companion; Harness retains its sidebar, navigation, settings, conversation, composer and permission controls. The included local simulation runs on `127.0.0.1` without an API key.

> **Independent development baseline**: Following [`BRAND_GUIDELINES.md`](BRAND_GUIDELINES.md), **DSH Prism** is a community adaptation, not an official release of DeepSeek AI or `@RMvdesi` / Obsidian Prism. npm publication remains disabled (`"private": true` on `ui-prism`). Current verification and remaining work are recorded in the [acceptance plan](PRISM-PLAN.md); the source is not a stable-release claim.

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

### Live DeepSeek API (Run from Source)

Configure your API key through a local environment variable, a local `.env`, or **Settings → Models**, then start the built workspace:

```sh
pnpm install
pnpm run build
pnpm dsh --profile web
```

Keep credentials out of source control. The mock demo does not verify real-provider behavior. See the [Providers guide](docs/user/guide/providers.md).

## Prism Studio Highlights (`@deepseek-ai/dsh-client-ui-prism`)

- **4 Core Palettes + Follow Host & 5 Accents**: `Obsidian Dark` (`obsidian`), `Warm Charcoal` (`warm`), `Daylight Crystal` (`crystal`), `Warm Alabaster` (`alabaster`), and `Follow Host` (`host`) with pre-boot anti-flash injection, 5 accents (`follow`, `cobalt`, `iris`, `amber`, `mono`), Smoked Obsidian bevels, and 5-step `CSS.highlights` ink streaming.
- **DeepSeek Whale Brand & `Deepy` Mascot**: DeepSeek Whale refraction emblem and interactive `Deepy` pixel whale companion (`whale` / `off`, zero crab/Clawd assets).
- **Shaders, Telemetry & Model Controls**: Optional closable Home Studio dashboard (`Overview`, `Models`, `Quotas`), WebGL2/2D ASCII Matrix Ripple with idle sleep, conversation aura, and a water vial inside the native context popover. Capacity comes from actual model metadata when available; quotas require an explicit provider. Optional model glyphs, crystal effort controls and the periodic model picker retain native model selection.
- **Workbench, Gateway & 9-Language I18n**: `/btw` context menu (`Shift+Right-Click` native), Inline Diff, Omni URL/file side-pane viewer, Thought Translator, Ghost Suggester and Wallpaper betas (`off` by default), damped-spring motion, sanitized JSON backup, and 9 UI locales + host `zh-CN` localizer. Optional translation can make external requests as described in the plugin documentation.

See [`packages/client/ui-prism/README.md`](packages/client/ui-prism/README.md) for full configuration details.

## Documentation & Governance

- **Plugin Documentation**: [`packages/client/ui-prism/README.md`](packages/client/ui-prism/README.md)
- **Development & Architecture**: [Development guide](docs/development.md), [Architecture documentation](docs/architecture.md), and [AGENTS.md](AGENTS.md)
- **Security & Releases**: [`SECURITY.md`](SECURITY.md) and [`CHANGELOG.md`](CHANGELOG.md)
- **Contributing & Brand Guidelines**: [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`BRAND_GUIDELINES.md`](BRAND_GUIDELINES.md)

## Licensing & Attribution

- **Licenses**: The Prism adaptation and assembled derivative use [`GPL-3.0-only`](LICENSE), with original attribution preserved in [`packages/client/ui-prism/NOTICE`](packages/client/ui-prism/NOTICE). Included Harness source retains its [`MIT notice`](LICENSE.harness); vendored components retain their individual notices.
- **Notices**: See [`NOTICE`](NOTICE) for repository-wide attribution and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for workspace third-party dependency licenses.
