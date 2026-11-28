# Security Policy — `@deepseek-ai/dsh-client-ui-prism`

## Security Architecture & Trust Boundaries

`@deepseek-ai/dsh-client-ui-prism` implements defense-in-depth across its host HTTP gateway, filesystem access helpers, and client rendering layer:

- **Loopback-Only `/prism-api/*` Gateway (`src/host/prism-gateway.ts`)**: All host endpoints (`inline-diff`, `omni/*`, `thought/rpc`, `suggester/rpc`, `wallpaper/*`, `studio/rpc`) validate loopback `Host` headers, reject cross-site `sec-fetch-site` and cross-origin/`'null'` `Origin` headers, and require a constant-time match against a per-boot 64-hex `X-Prism-Token` (or `?token=`) generated in memory at startup.
- **Omni HTML Sandbox Isolation (`src/host/omni-server.ts`)**: Local HTML preview mounts use directory-scoped `HMAC-SHA256` read-only sub-tokens and render inside restricted `<iframe>` sandboxes without `allow-same-origin`, preventing local previews from accessing the master `X-Prism-Token` or host APIs.
- **Path & Credential Guards (`src/host/path-guard.ts`, `src/host/inline-diff.ts`)**: Local file inspection and inline Git diff operations canonicalize paths via `realpathSync`, reject UNC/NT device paths and NTFS Alternate Data Streams, enforce Git repository boundaries (`--literal-pathspecs`, `--no-optional-locks`), and fail closed on `.git` gitfiles or sensitive credential files/directories (`.ssh`, `.aws`, `.dsh/.credentials.yaml`, `.env*`, etc.).
- **Thought Translator & SSRF Hardening (`src/host/thought-proxy.ts`)**: External AI polishing requests disable HTTP redirects, block cloud metadata / link-local / high-risk internal targets, prevent cross-origin API key reuse, and persist user-supplied endpoint keys locally with `0o600` file permissions while redacting secrets in UI/config exports (`src/shared/schema.ts`).
- **Wallpaper Magic-Byte Verification (`src/host/wallpaper-service.ts`)**: Local image/video wallpapers are validated against actual file headers (magic bytes) in addition to extension checks and streamed strictly over `127.0.0.1` with HTTP `206 Range` support.
- **XSS & Injection Prevention**: Client UI components use React JSX / safe DOM APIs with zero `innerHTML`, `outerHTML`, or `insertAdjacentHTML`, and CSS custom font inputs are strictly sanitized (`src/shared/fonts.ts`).

## Reporting Security Issues

This repository operates under a local-only open-source packaging posture (no public upstream release channel). If you discover a security vulnerability in `packages/client/ui-prism/`, please document the reproduction steps, affected endpoint or module, and impact locally in your review/issue tracker without publishing exploit details or secrets externally.
