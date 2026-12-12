# DSH Obsidian Prism

English | [中文](installation.zh.md)

**Soft light, pixel companions, and room to focus.** Prism brings the Obsidian Prism visual experience into your existing DeepSeek Harness.

## In your workspace

| | Experience |
| --- | --- |
| Light and companions | Glyph ripples for new chats, a persistent horizon for conversations, and pixel companions that keep their positions and stacks. |
| A quieter layout | A white reading area, a near-white project sidebar, compact actions, and a composer with breathing room. |
| Native controls | Current-provider models, reasoning levels, project access modes, and the original file, terminal, and browser tools. |
| Clear statistics | Separate speed, cache, and context cards using recorded session values. Missing capacity is stated explicitly. |

## Install v0.0.19

The v0.0.19 [installed receipt](upstream-evidence/native-v0.0.19.json) records 88 functional checks on the same 18 JavaScript files. See the [release record](releases/v0.0.19.md#integration-status) for the archive, SHA-256 and native Add Plugin/cold-restart validation.

In **Plugins → Add Plugin**, select the downloaded `.tgz` or paste its release URL, then enable **Prism Theme**. The integration target is Harness `0.2.2-rc.5`. [Download v0.0.19](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.19) · [SHA-256 checksums](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.19/SHA256SUMS.txt)

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.19.tgz"
```

The web app uses the `web` profile. Harness reports whether activation needs a restart.

## Changes in v0.0.19

After [v0.0.18](releases/v0.0.18.md), current changes refine delegated micro-interaction targets, native-control press exclusions and geometry reads before animation writes. Strict focus distinguishes completion, Send and Stop ownership; one native theme-transition owner bounds stalled reveals and settles cancellation.

Caret work covers native-selection fallback, IME, reference/line-break geometry, scrolling and stale callbacks. Stream effects recognize native live prose, highlight appended ranges and retire pending effects on disable/detach. Animated-icon descriptors add `panel-right`; the actual native right-panel toggle uses the right rail and retains its native action. Harness keeps input, sessions, models, permissions, layout and UI/terminal ownership. [Full v0.0.19 source and validation](releases/v0.0.19.md).

<a id="missing-package-files"></a>

## `ENOENT` / missing entry or locale files

`failed to import ... lib/index.js` or `scandir ... locale` means those files are
missing from the directory Harness actually resolved. A path such as
`Desktop\prism-install\package\package` calls for checking the saved dependency
source; the directory's name alone does not establish corruption. Install the
complete release archive, including its entry, icon, deferred modules and locales.
Check its SHA-256 against `SHA256SUMS.txt` from the same release. The
[v0.0.19 installation receipt](upstream-evidence/native-v0.0.19.json)
records only the named accepted behaviors of this exact build.

1. Keep the current profile, chats, settings and other plugins. In **Plugins → Add Plugin**, paste the `.tgz` URL below directly.
2. Enable **Prism Theme** after installation, then **fully quit Harness, including its tray process, and reopen it** if activation fails or an old path persists. Refreshing a browser page need not clear the Host's module cache.
3. After installing v0.0.19, check that the Plugins page shows **Prism Theme / 0.0.19** without the missing-file diagnostic. Stop loading an incomplete extracted directory.

```text
https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.19/dsh-obsidian-prism-0.0.19.tgz
```

The bundled Harness CLI can also repair the source in the same desktop profile:

```powershell
dsh plugin --profile desktop add "https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.19/dsh-obsidian-prism-0.0.19.tgz"
```

Fully restart afterward. Fresh installation, replacement of a missing-file local
directory and cold restart were verified in isolation for v0.0.9; all 24 files in
that historical recovery check matched its public archive. The
third-party machine's original source/path transition still needs its own saved
dependency and installation log. Include the Harness version, steps, complete
error and native installation log in a report; keep API keys and credentials private.

## Settings and updates

**Settings → Prism Theme** manages palettes, motion, fonts, and companions. The update card sits at the top of this detail page and is also available in theme settings. Both entries check GitHub on entry. Choose **Install update** when a release is available; Harness installs it in place and preserves the current profile settings. Local `.tgz` and GitHub asset installs use the same update path.

The update card checks the public record for the package name, exact download URL, SHA-256 digest field, and file size before handing the release to the native installer. Auto review is available in the composer through the native **Auto Authorization Review** plugin when enabled.

Version 0.0.4 declares the native Remote installation service explicitly. Older
release buttons cannot be changed retroactively: if one fails, use **Plugins →
Add Plugin** with the new release URL once. This replaces the package in the
same profile and keeps the settings. Subsequent updates use the theme's card.
If Harness installs the exact package but cannot hot-enable a client bundle that
is already loaded, the card reports the installed version as awaiting restart.
It does not treat that successful package write as a failed update.

Automatic checks are shared for one minute; **Check for updates** requests a
fresh check. The Stable channel offers public stable releases; Beta also offers
public beta/rc builds. Automatic installation is off by default. If enabled in
Prism settings, it installs only while all sessions are idle and the application
is visible, checking those conditions again immediately before installation.
It never restarts Harness automatically. Manual and automatic installs use one
shared installation lane. The
card compares the native result and installed manifest with the requested
package/version. A newer package on disk is shown as awaiting restart even if
the old client module was reloaded. Restart Harness only after saving active work.

Failures show the check, installation, or activation stage, recovery guidance,
and the native log path when provided. A migrated profile can fail with
`ERR_PNPM_UNEXPECTED_VIRTUAL_STORE`: repair that profile's dependency paths
through Harness before retrying. Repeated theme downloads cannot repair a host
profile path mismatch. Other common causes include network, disk space,
permissions, blocked builds, and host compatibility.

Web links follow **General Settings → Default website opening**. If the built-in
browser is unavailable, Harness opens the system browser. The start page lists
only tools registered by the current host; its search filters these tools or
opens a URL. It does not invent a global file-search service.
It neither lists nor records recent website visits.

The optional periodic keyboard is available from the model menu or a long press
on the model trigger after enabling it in Prism settings. It uses native models
and efforts; selecting them does not grant extra permissions. Optional project
partitions and the separate Chat organization also use native sessions.

## Compatibility

Speed, cache, and context readouts use Harness session samples. When capacity is unavailable, Prism shows the known values and an empty context bottle. DS Bot 0.4.7 retains its own composer and voice controls without extra Prism metric buttons. Wallpaper, thought translation, suggestions, and file previews use this plugin's local services through the native Harness HTTP interface. See the [adaptation matrix](adaptation.md) for platform differences and verified settings.

`completeParity:false` remains. Exact upstream sidebar chat/composer FLIP is still partial under native layout ownership, and the [full-source segment audit](upstream-segment-audit.md) remains incomplete. The pale sidebar, white chat and companion artwork remain. Local-font availability depends on browser support and permission; controlled font/battery fixtures do not establish real OS font-permission or physical battery validation. Caret, stream, theme, icon and menu installed checks are bounded by the exact behaviors and fixtures in the v0.0.19 receipt. Context commands prepare drafts without submission. Physical IME, OS rendering and exhaustive icon rerenders are separate scopes.

## Upstream and license

An independently maintained adaptation of **RMvdesi’s Obsidian Prism** for **DeepSeek Harness**, distributed under GPL-3.0-only. Original artwork and optical effects retain their attribution; Harness retains its MIT notices. [Source and credits](https://github.com/daniei-chen/dsh-obsidian-prism) · [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)
