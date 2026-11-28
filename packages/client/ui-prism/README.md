# @deepseek-ai/dsh-client-ui-prism

English | [中文](README.zh.md)

Optical UI, visual telemetry, and workbench enhancement plugin for DeepSeek Harness — a dual-half Cordis port of [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) by [@RMvdesi](https://github.com/RMvdesi), adapted around the DeepSeek Whale brand identity with zero legacy non-whale mascot assets.

> **Non-Affiliation Notice**: This package is an independent community port built on DeepSeek Harness in accordance with [`BRAND_GUIDELINES.md`](../../../BRAND_GUIDELINES.md). It is not an official release of DeepSeek AI or `@RMvdesi` / Obsidian Prism.

## Activation and Quick Start

`@deepseek-ai/dsh-client-ui-prism` is already composed into `@deepseek-ai/dsh-web-app` via [`packages/bundle/web-app/cordis.patch.yml`](../../bundle/web-app/cordis.patch.yml) (`dsh.client` with `platform: "web"` and `immediately: true`). Do not run `dsh plugin add` for this package; build the workspace and launch either the keyless offline mock server or the live DeepSeek Web UI directly from the repository root:

```sh
pnpm install
pnpm run build

# Keyless 127.0.0.1 offline simulation (http://127.0.0.1:3080, isolated .dsh-mock home)
pnpm run dev:mock

# Or live DeepSeek API mode
DEEPSEEK_API_KEY=your_api_key pnpm dsh web
```

Once the Web UI loads, open **Settings → Prism** (or click the sidebar footer quick switcher) to customize palettes, presets, mascot, and workbench modules, or import [`config.example.json`](./config.example.json).

## Implemented Capabilities

| Area | Implemented Behavior | Configuration / Module |
| :--- | :--- | :--- |
| **Palettes & Follow Host** | 4 palettes (`obsidian`, `warm`, `crystal`, `alabaster`) + `host` OS sync with pre-boot anti-flash injection | `palette`, `lightPreset`, `src/host/preboot.ts` |
| **Accents & Surfaces** | 5 accents (`follow`, `cobalt`, `iris`, `amber`, `mono`), 3 corner styles (`sharp`, `balanced`, `soft`), Smoked Obsidian bevels, 5-step `CSS.highlights` ink streaming | `accentTone`, `cornerStyle`, `ambientIntensity`, `darkAura`, `darkAuraStyle` |
| **DeepSeek Whale & Deepy** | DeepSeek Whale refraction emblem + interactive `Deepy` pixel whale mascot (`whale` / `off`, drag, pet, spout, sleep/stream states; zero crab assets) | `mascot`, `logoInk`, `src/client/runtime/whale-rig.ts`, `WhaleCastingStage.tsx` |
| **Home Studio & Shaders** | Home Studio dashboard (`Overview`, `Models`, `Quotas`), WebGL2/2D ASCII Matrix Ripple (`0fps` idle sleep), and 32% Horizon Aura | `homeLayout`, `homeRipple`, `convRipple`, `PrismHomeStudio.tsx` |
| **512K Telemetry & Controls** | 512K Physical Water Vial (`Vial` / `Bar`, `compact` / `both`), Model Glyphs, Cut-Crystal bar, Effort Slider, and `420ms` long-press 3D Periodic Picker | `telemetryModule`, `telemetryQuotaMode`, `effortSliderModule`, `effortMemory`, `periodicModelPicker` |
| **Workbench & Omni** | `/btw` context menu (`Shift+Right-Click` native), Inline Diff cards, Omni bare URL/file side-pane viewer, sticky/foldable code blocks (`>= 48` lines), right-rail outline | `contextMenu`, `omniModule`, `linkTarget`, `sidebarRestyle`, `sidebarCompact`, `sidebarNavFold` |
| **AI & Beta Modules** | Thought Translator (`off` / `machine` / `ai`, `immersive` / `bilingual`), Ghost Prompt Suggester, Wallpaper Studio Beta, Sidebar Studio Chat Mode Beta (`off` by default) | `thoughtTranslate`, `thoughtTrigger`, `thoughtView`, `sidebarStudio` |
| **Motion & 9-Language I18n** | 4-tier damped-spring Motion Engine (`off`, `subtle`, `standard`, `ultra`) + 3 Scene Presets (`ultra`, `focus`, `eco`), 21 animated icons, 9 UI locales + host `zh-CN` localizer | `motionLevel`, `targetFps`, `language`, `hostLocalization`, `src/shared/i18n.ts` |

## Shortcuts, Slash Commands, and Configuration

- **Keyboard shortcuts**: `Alt+ArrowUp` / `Alt+ArrowDown` jumps between conversation turns; `Shift+Right-Click` bypasses the Prism `/btw` menu to open the native browser menu; `Tab` accepts Ghost Prompt Suggester completions; `420ms` long-press on the model selector opens the 3D Periodic Picker.
- **Slash commands**: `/btw` opens a contextual side-question prompt from the right-click menu; `/compact`, `/plan`, `/learn`, and `/grill-me` dispatch preset prompts into the composer.
- **54-key schema + sanitized backup**: [`src/shared/schema.ts`](./src/shared/schema.ts) registers 54 canonical configuration keys plus the `enabled` master switch under the durable `ui-prism` scope, paired with sanitized JSON export/import (`obsidian-prism-config-v1`) and [`config.example.json`](./config.example.json).

## Host Gateway and Security Boundary

- **Loopback `/prism-api/*` isolation**: [`src/host/prism-gateway.ts`](./src/host/prism-gateway.ts) serves `inline-diff`, `omni/*`, `thought/rpc`, `suggester/rpc`, `wallpaper/*`, and `studio/rpc` strictly to loopback requests (`Host`, non-cross-site `sec-fetch-site`, same-authority `Origin`) authenticated with a per-boot 64-hex `X-Prism-Token` (plus directory-scoped HMAC-SHA256 tokens for Omni HTML sandboxes).
- **Path & SSRF hardening**: See [`SECURITY.md`](./SECURITY.md) for `realpath`/UNC/symlink/`.git` guards, Thought Translator SSRF protection with `0o600` credential storage, and Wallpaper magic-byte verification.

## Architecture, Licensing, and Attribution

- **Dual-half Cordis design**: [`src/index.ts`](./src/index.ts) registers the host `ui-prism` settings scope, `/prism-api/*` gateway, and `webserver/index-inject` pre-boot anti-flash injector; [`src/client/index.ts`](./src/client/index.ts) runs purely in the browser via `ctx.theme`, `ctx.slots`, `ctx.settingsScope`, and `ctx.locale`.
- **GPL-3.0-only & Section 7 attribution**: Licensed under [`GPL-3.0-only`](./LICENSE) with mandatory Section 7 attribution and modification logs in [`NOTICE`](./NOTICE), upstream MIT notices in [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md), release history in [`CHANGELOG.md`](./CHANGELOG.md), and contributor rules in [`CONTRIBUTING.md`](./CONTRIBUTING.md). Ported from [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) by [@RMvdesi](https://github.com/RMvdesi).

## Model Experience

None, as this package implements browser-side optical theming, telemetry HUDs, and client workbench ergonomics; nothing here modifies or enters provider model requests.

#### KV Cache effect

None; this package neither assembles nor mutates provider prompts, prefixes, or tool schemas.

## Known Limitations and Deferred Work

- **Beta modules disabled by default**: Sidebar Studio Chat Mode (`sidebarStudio: "off"`) and Wallpaper Studio remain opt-in Beta capabilities disabled by default to avoid background resource usage.
- **Thought Translator AI mode endpoint**: Built-in `machine` translation works offline out of the box, whereas `ai` polish mode requires the user to configure a local (Ollama/LM Studio/vLLM) or external OpenAI-compatible endpoint.
- **Local-only repository posture**: Pursuant to project non-publication constraints, `"private": true` is retained in [`package.json`](./package.json) with no `publishConfig` or external npm publication target.
