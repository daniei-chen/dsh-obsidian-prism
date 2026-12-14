// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism beta.10 dock-tab-appearance.js:83–86,92–97.
// The Harness owns text/terminal font families. Keep exact strings in memory only.
import type { NativePrismSettings } from '../../../settings.ts'
import type { NativeAppearanceRuntime } from '../../shared/native-appearance.ts'
import type { PrismSettings } from '../../shared/schema.ts'

export type VisualAccents = Pick<PrismSettings, 'userBubbleStyle' | 'permissionIconTone'>
export interface CustomAssets { customCss: PrismSettings['customCss']; text: string; terminal: string }
export type AppearanceGroup = 'visualAccents' | 'customAssets'
export const accentsEnabled = (v: VisualAccents) => v.userBubbleStyle !== 'classic' || v.permissionIconTone !== 'off'
export const assetsEnabled = (v: CustomAssets) => v.customCss === 'on' || !!v.text || !!v.terminal
export const readAssets = (customCss: CustomAssets['customCss'], families?: Partial<Record<'text' | 'terminal', string>>): CustomAssets => ({
  customCss, text: families?.text ?? '', terminal: families?.terminal ?? '',
})

/** Each instance belongs to one active plugin. No settings or snapshots cross profiles. */
export function createAppearanceGroups(settings: Pick<NativePrismSettings, 'getSettings' | 'patch'>,
  theme: Pick<NativeAppearanceRuntime, 'getTheme' | 'setFontFamily'>) {
  let accents: VisualAccents | undefined
  let assets: CustomAssets | undefined
  let pending = false
  const currentAssets = () => readAssets(settings.getSettings().customCss, theme.getTheme().fontFamilies)
  const changed = () => new Error('Appearance settings changed during the operation')
  return async (change: { group: 'visualAccents'; before: VisualAccents } | { group: 'customAssets'; before: CustomAssets }) => {
    if (pending) throw changed()
    pending = true
    try {
      if (change.group === 'visualAccents') {
        const { userBubbleStyle, permissionIconTone } = settings.getSettings()
        if (change.before.userBubbleStyle !== userBubbleStyle || change.before.permissionIconTone !== permissionIconTone) throw changed()
        const current = { userBubbleStyle, permissionIconTone }
        if (accentsEnabled(current)) {
          await settings.patch({ userBubbleStyle: 'classic', permissionIconTone: 'off' })
          accents = current
        } else await settings.patch(accents ?? { userBubbleStyle: 'prism' })
        return
      }
      const before = currentAssets()
      if (before.customCss !== change.before.customCss || before.text !== change.before.text || before.terminal !== change.before.terminal) throw changed()
      const disabling = assetsEnabled(before)
      const next = disabling ? readAssets('off') : assets ?? readAssets('on')
      const cssChanged = next.customCss !== before.customCss
      if (cssChanged) await settings.patch({ customCss: next.customCss })
      const applied: Array<'text' | 'terminal'> = []
      try {
        // A peer may have edited either family while the plugin form was saving.
        const live = currentAssets()
        if (live.text !== before.text || live.terminal !== before.terminal || live.customCss !== next.customCss) throw changed()
        for (const role of ['text', 'terminal'] as const) {
          if (next[role] === before[role]) continue
          // A setter can synchronously notify another native settings subscriber.
          if (currentAssets()[role] !== before[role]) throw changed()
          applied.push(role)
          theme.setFontFamily(role, next[role])
        }
      } catch (error) {
        for (const role of applied.reverse()) {
          if (currentAssets()[role] !== next[role]) continue
          // Even if one native owner refuses recovery, still restore the other owners.
          try { theme.setFontFamily(role, before[role]) } catch { /* Surface the original failure below. */ }
        }
        if (cssChanged && settings.getSettings().customCss === next.customCss) await settings.patch({customCss:before.customCss})
        throw error
      }
      if (disabling) assets = before
    } finally { pending = false }
  }
}

export type ApplyAppearanceGroup = ReturnType<typeof createAppearanceGroups>
