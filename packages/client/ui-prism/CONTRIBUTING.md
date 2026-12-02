# Contributing to `@deepseek-ai/dsh-client-ui-prism`

Thank you for contributing to the DeepSeek Harness port of [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism).

## License & Attribution Obligations (`GPL-3.0-only` + `NOTICE`)

- All contributions to `packages/client/ui-prism/` are licensed inbound and outbound under **`GPL-3.0-only`** (see [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE)).
- Preserve attribution to `@RMvdesi` (`https://github.com/RMvdesi/obsidian-prism`) and all absorbed MIT-licensed upstream components in [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
- Follow [`BRAND_GUIDELINES.md`](../../../BRAND_GUIDELINES.md): refer to the project as **DSH Prism** ("built on DeepSeek Harness"), never impersonate official DeepSeek AI or `@RMvdesi` releases, and retain `"private": true` in `package.json` per local-only policy.

## Engineering & Hygiene Rules

- **Pinned companion rig**: The whale uses the DeepSeek-blue Deepy artwork. Crab, cat, dragon and crew modes come from the pinned upstream `dual-mascot-rig.js`; update their interaction source, license notice and fixed commit together.
- **DOM & CSS Purity**: Never use `innerHTML`, `outerHTML`, or `insertAdjacentHTML`; never use `:has(...)` selectors or non-ASCII bytes in `src/client/styles/*.css`.
- **Client Bundle Purity**: `src/client/**` must only import browser-safe dependencies and interact with host services through Cordis (`ctx.theme`, `ctx.slots`, `ctx.settingsScope`, `ctx.locale`) or authenticated `/prism-api/*` calls.
- **Single-Line Markdown Paragraphs**: Every prose paragraph in `.md` files under `packages/client/ui-prism/` must occupy one physical line (`pnpm run verify-md-wrap`), and `README.md` / `README.zh.md` must maintain structural parity (`pnpm run verify-translation-pairing`).

## Local Development & Verification Commands

Run all commands from the repository root (`deepseek_harness_prism`):

```sh
pnpm run build
pnpm run typecheck
pnpm run lint
pnpm exec vitest run packages/client/ui-prism/tests
pnpm run constraints
pnpm run publint
pnpm run verify-dsh-package-licenses
pnpm run verify-md-wrap
pnpm run verify-md-links
pnpm run verify-translation-pairing packages/client/ui-prism/README.md
```

For interactive local testing without an external API key, run `pnpm run dev:mock` and open `http://127.0.0.1:3080`. Never execute `npm publish`, `pnpm publish`, `git push`, or `gh release`.
