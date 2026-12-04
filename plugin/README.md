# DSH Obsidian Prism

English | [中文](README.zh.md)

**An optical theme for DeepSeek Harness.** Organize conversations around a softly lit composer, pixel companions, and native tools.

## Install v0.0.1

In **Plugins → Add Plugin**, select a local `.tgz` or paste the release asset URL. The verified host version is Harness `0.2.2-rc.5`. [GitHub release](https://github.com/daniei-chen/dsh-obsidian-prism/releases/tag/v0.0.1)

```powershell
dsh plugin --profile desktop add "D:\Downloads\dsh-obsidian-prism-0.0.1.tgz"
```

The web app uses the `web` profile. Harness reports whether activation needs a restart.

## Settings and updates

**Settings → Prism Theme** manages palettes, motion, fonts, and companions. **Plugins → Prism Theme** and the theme settings both check GitHub for a newer release on entry. Choose **Install update** to upgrade in place through Harness and keep the current profile settings. Local `.tgz` and GitHub asset installs use the same update path.

The update card checks the public record for the package name, exact download URL, SHA-256 digest field, and file size before handing the release to the native installer. Auto review is available in the composer through the native **Auto Authorization Review** plugin when enabled.

## Compatibility

Speed, cache, and context readouts use Harness session samples. When capacity is unavailable, Prism shows the known values. Optional local services for wallpaper, thought translation, suggestions, and file previews require the host’s `/prism-api`.

Prism adapts Obsidian Prism by RMvdesi under GPL-3.0-only. [Source and credits](https://github.com/daniei-chen/dsh-obsidian-prism) · [Upstream](https://github.com/RMvdesi/obsidian-prism)
