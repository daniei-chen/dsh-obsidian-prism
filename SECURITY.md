# Security Policy — DSH Prism

## Local-First Security Architecture

DSH Prism is engineered for strictly local execution (`127.0.0.1`) with layered protections across the host runtime, mock simulation stack, and `@deepseek-ai/dsh-client-ui-prism`:

- **Loopback Binding & Gateway Authentication**: Both `pnpm dsh web` and `pnpm run dev:mock` bind to `127.0.0.1`. All `/prism-api/*` host endpoints validate loopback `Host`, non-cross-site `sec-fetch-site`, same-authority `Origin`, and a per-boot 64-hex `X-Prism-Token` (see [`packages/client/ui-prism/SECURITY.md`](packages/client/ui-prism/SECURITY.md)).
- **Isolated Mock Home (`scripts/dev-mock.ts`)**: `pnpm run dev:mock` stores mock settings and credentials in an isolated `.dsh-mock` directory and refuses to operate on `~/.dsh`, any subpath inside `~/.dsh/*`, or `--reset` on any ancestor directory containing `~/.dsh`.
- **Path, Sandbox & SSRF Defenses**: `ui-prism` enforces `realpathSync` canonicalization, UNC/NT device path & ADS blocking, `.git`/credential-file deny-lists, restricted HTML preview `<iframe>` sandboxes without `allow-same-origin` (using directory-scoped `HMAC-SHA256` tokens), redirect-disabled SSRF filtering in `thought-proxy.ts` with `0o600` local credential storage, and magic-byte validation for local wallpapers.
- **No External Publishing (R3)**: External release scripts (`scripts/release/publish.ts` and `scripts/publish-npm-baseline.ts`) block external npm publication unless `DSH_ALLOW_EXTERNAL_PUBLISH=1` is explicitly set, and `packages/client/ui-prism/package.json` enforces `"private": true`.

## Reporting Security Issues

This repository is maintained as a local-only open-source project without an external publication target. Report security findings locally within your review or issue workflow, including reproduction details and affected file paths, without disclosing credentials or live user data.
