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

## Install v0.0.2

In **Plugins → Add Plugin**, select the downloaded `.tgz` or paste its release URL, then enable **Prism Theme**. The verified host version is Harness `0.2.2-rc.5`. [Download v0.0.2](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.2)

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.2.tgz"
```

The web app uses the `web` profile. Harness reports whether activation needs a restart.

## Settings and updates

**Settings → Prism Theme** manages palettes, motion, fonts, and companions. The update card sits at the top of this detail page and is also available in theme settings. Both entries check GitHub on entry. Choose **Install update** when a release is available; Harness installs it in place and preserves the current profile settings. Local `.tgz` and GitHub asset installs use the same update path.

The update card checks the public record for the package name, exact download URL, SHA-256 digest field, and file size before handing the release to the native installer. Auto review is available in the composer through the native **Auto Authorization Review** plugin when enabled.

## Compatibility

Speed, cache, and context readouts use Harness session samples. When capacity is unavailable, Prism shows the known values. Optional local services for wallpaper, thought translation, suggestions, and file previews require the host’s `/prism-api`.

## Upstream and license

An independently maintained adaptation of **RMvdesi’s Obsidian Prism** for **DeepSeek Harness**, distributed under GPL-3.0-only. Original artwork and optical effects retain their attribution; Harness retains its MIT notices. [Source and credits](https://github.com/daniei-chen/dsh-obsidian-prism) · [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)
