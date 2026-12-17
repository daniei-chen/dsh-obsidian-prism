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

## Install v0.0.42

The floating Host CPU capture launcher is hidden in both enabled and disabled Prism appearance modes. Other Harness menus and the Inspector panel remain native.

Enable composer restyling and conversation lighting to see the glow through the input card. Turning off restyling restores the native surface. Wallpaper mode keeps its own material settings.

If the previous settings panel stays unavailable or appears disabled before loading, install `dsh-obsidian-prism-0.0.42.tgz` through native Plugins → Add Plugin. It waits for a confirmed Host snapshot and does not overwrite saved preferences with temporary defaults. Keep your profile and conversations.

Use the [release page](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.42) for the package and checksums.

If an older Prism version reports `pluginManager/listBundles expected 1 argument(s), got 0`, install the package below once through Harness **Add Plugin**. The corrected updater is inside the new package.

In **Plugins → Add Plugin**, select the complete `.tgz` or paste the URL below, then enable **Prism Theme**. The integration target is Harness `0.3.0-rc.3`. Retain existing configuration and sessions; Harness reports whether activation requires a restart.

```text
https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.42/dsh-obsidian-prism-0.0.42.tgz
```

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.42.tgz"
```

Use the `web` profile for web. [Release notes and integration scope](releases/v0.0.42.md#integration-status) · [SHA-256](https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.42/SHA256SUMS.txt)

Sidebar FLIP handles per-element translation only for a wide, single conversation with stable content width and a closed resource panel. Other layout remains native. `completeParity:false`; the source migration continues.

<a id="missing-package-files"></a>

## `ENOENT` / missing entry or locale files

`failed to import ... lib/index.js` or `scandir ... locale` means those files are
missing from the directory Harness actually resolved. A path such as
`Desktop\prism-install\package\package` calls for checking the saved dependency
source; the directory's name alone does not establish corruption. Install the
complete release archive, including its entry, icon, deferred modules and locales.
Check its SHA-256 against `SHA256SUMS.txt` from the same release. The
[historical v0.0.19 installed functional receipt](upstream-evidence/native-v0.0.19.json)
records only that build's named accepted behaviors; it does not establish current release acceptance.

1. Keep the current profile, chats, settings and other plugins. In **Plugins → Add Plugin**, paste the `.tgz` URL below directly.
2. Enable **Prism Theme** after installation, then **fully quit Harness, including its tray process, and reopen it** if activation fails or an old path persists. Refreshing a browser page need not clear the Host's module cache.
3. After installing v0.0.38, check that the Plugins page shows **Prism Theme / 0.0.38** and that the settings panel reaches a localized ready state. Stop loading an incomplete extracted directory.

```text
https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.38/dsh-obsidian-prism-0.0.38.tgz
```

The bundled Harness CLI can also repair the source in the same desktop profile:

```powershell
dsh plugin --profile desktop add "https://github.com/daniei-chen/dsh-obsidian-prism/releases/download/v0.0.38/dsh-obsidian-prism-0.0.38.tgz"
```

Fully restart afterward. Fresh installation, replacement of a missing-file local
directory and cold restart were verified in isolation for v0.0.9; all 24 files in
that historical recovery check matched its public archive. The
third-party machine's original source/path transition still needs its own saved
dependency and installation log. Include the Harness version, steps, complete
error and native installation log in a report; keep API keys and credentials private.

## What's new in v0.0.38

- The wallpaper summary follows real renderer loading, decoding, failures and safe fallback; saving settings no longer claims that media is ready.
- Images recovered through the Host fallback show a distinct localized status, with separate warning and error tones.
- Pick, clear and apply share a pending-operation lock and recover after failure or cancellation.

See the [release notes and integration scope](releases/v0.0.38.md#integration-status).

## What's new in v0.0.37

- Workspace moves validate the target and running state before changing organization. Batch operations preflight every item, while Harness retains session, model and permission ownership.
- Thought translation applies bounded request deadlines, cancellation cleanup and hidden-think-tag cleanup on the real Host response path.
- File previews handle XHTML and transient file locks, validate external protocols and release active streams when a pane closes. Error cards redact sensitive details and offer a retry.
- Workbench code navigation, native sidebar completion, Home Studio usage freshness, mascot typing/scroll interaction, and wallpaper gallery filtering gain upstream-aligned behavior.

See the [release notes and integration scope](releases/v0.0.37.md#integration-status). The adapter keeps Harness in control of the native browser and conversation lifecycle.

## What's new in v0.0.35

- Settings wait for confirmed Host configuration, localize loading and read errors, and do not write placeholder defaults.
- Read-only profiles keep their confirmed values while Prism write controls stay locked; configuration navigation, search and export remain usable.
- Wallpaper opacity, blur, dim and conversation overlay preview locally and commit once.

## What's new in v0.0.34

- Drag wallpaper opacity for a local preview. Release to save once or return to the starting value to skip saving.
- Compare default and current values in Modified only. Reset the native theme without changing the Prism palette.
- Import supported theme preferences from a Dock export. Hover or focus the light-theme pause notice to keep it visible.
- Update cards, auto-compact thresholds and profile actions now use all nine interface languages.

## Using the changes in v0.0.33

- **Conversation glow.** Leave the bottom glow enabled. It recovers automatically if the canvas detaches or the WebGL context is lost during a chat switch.
- **Effort slider.** Open the model menu and move the pointer near the crystal knob to light its rim. Drag to preview a level. The color boundary follows the knob’s center, including at both ends of the track.
- **Settings search.** Search for **Compact Sidebar Rows** or **Fold Extra Sidebar Items**. If **Sidebar Prism Restyle** is off, press Enter to focus that switch. Turn it on, then select the result again to reach the setting. **Composer Placeholder Style** works the same way with **Faceted Composer Card**.
- **Workshop.** If a scanned video becomes unavailable and its cover appears instead, the same artwork stays selected. You do not need to select it again.

## Using the changes in v0.0.32

In Prism settings, press `/` from a tab or ordinary button, cycle through matches with Up and Down, then press Enter to focus the control. IME composition keeps the active page. Clearing the query keeps the modified-only filter.

Explore Home Studio’s heatmap with the keyboard. Current workspace follows directory changes and reports when the directory is unavailable.

No theme reset is needed. Open an existing chat to see the glow on both sides of the composer and along the lower edge. Subtle motion keeps a still frame. Motion Off or zero ambient intensity hides it.

The conversation glow follows the wallpaper’s four colors or monochrome style. Turning off bottom glow releases its canvas and Worker.

Turning off the home layout stops home effects while conversation effects keep their own settings. Motion controls explain when a preference is being overridden.

Moving over the native input or a foreground control no longer disturbs the home ripple field.

## Using the changes in v0.0.28

Search for the active theme, scene and custom fonts. The native content size and Prism panel size have separate results.

Save chat, code, interface and terminal fonts with Ctrl/Cmd+S and retry failed saves. Resolve competing interface or terminal edits by keeping your draft or accepting the latest value.

Palette and bottom glow controls explain the effect of an active wallpaper and stay editable.

## Using the changes in v0.0.27

Choose a companion preset in Workspace. Undo a dismissal within eight seconds. If Star Tavern cannot load, you can still edit individual companions.

Toggle visual accents together and preview aura strength and bubble materials. Switching the font and CSS group preserves the current CSS draft.

Pulse keeps at least one visible metric when editing the list.

## Using the changes in v0.0.26

Check Bond progress in Workspace and press Enter to open the Codex. Star Tavern keeps animating on blur and pauses at 80% coverage.

Service settings show the translation, suggestion and enhancement accounts separately. Save drafts before switching profiles and filter fetched models locally.

## Using the changes in v0.0.25

Set a translation model per service or clear it to use the default. Save a custom translation instruction separately with Ctrl/Cmd+S. Diagnosis reads the catalog; Send Test checks an actual translation.

## Features from v0.0.24

**Reasoning effort.** The label and level color change as soon as you choose a level. Tick highlights, fill opacity and the number and speed of stars follow the knob frame by frame until it settles. Dragging previews the choice. Releasing the knob applies it once.

**Custom CSS.** In `custom.css`, set `--ag-prism-ui-font`, `--ag-prism-chat-font` or `--ag-prism-code-font` on `:root`. Each variable overrides only its own font setting. Leave a variable unset to keep your existing preference. An older reload cannot overwrite a newer save in the editor.

**Project partitions and Chat.** Use a project’s partition menu to move it or create a partition. Use the arrows to reorder partitions. Searching temporarily expands matches. The short list keeps the current conversation visible, and **Show more** reveals the rest. On Harness 0.3.0-rc.3, Chat checks tools in the current scope and blocks calls if the list is unavailable or the tool definition has changed.

**Prompt enhancer.** Select **Load enhancer settings**, then choose **Use active endpoint** or pin a Thought translator endpoint. Enter a model ID or select **Fetch Models**. Switching endpoints clears the previous model override and catalog. Fetch and **Test connection** use your edits. Choose **Save** to apply them to enhancement.

If you specify a model or the endpoint has a default, the only test prompt is `Reply with OK.` Otherwise, **Test connection** checks the catalog without testing generation. Neither diagnostic sends your draft or recent conversation. If a pinned endpoint is disabled or deleted, enhancement stops until you restore it or explicitly choose another endpoint.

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

`completeParity:false` remains. Exact upstream sidebar chat/composer FLIP is still partial under native layout ownership, and the [full-source segment audit](upstream-segment-audit.md) remains incomplete. The pale sidebar, white chat and companion artwork remain. Local-font availability depends on browser support and permission; controlled font/battery fixtures do not establish real OS font-permission or physical battery validation. Historical caret, stream, theme, icon and menu installed checks cover only the named behaviors and fixtures in the [v0.0.19 receipt](upstream-evidence/native-v0.0.19.json). v0.0.23 did not rerun that motion suite. Its verification record covers only the groups listed for that build. Context commands prepare drafts without submission. Physical IME, OS rendering and exhaustive icon rerenders are separate scopes.

## Upstream and license

An independently maintained adaptation of **RMvdesi’s Obsidian Prism** for **DeepSeek Harness**, distributed under GPL-3.0-only. Original artwork and optical effects retain their attribution; Harness retains its MIT notices. [Source and credits](https://github.com/daniei-chen/dsh-obsidian-prism) · [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)
