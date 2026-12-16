// Obsidian Prism beta.10 wallpaper-settings-ui.js:24–32,179–202; GPL-3.0-only.
// Native adapter shows the confirmed Host selection, never an unsaved path.
import type { ReactNode } from 'react'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { WALLPAPER_CARD_COPY } from './wallpaper-card-copy.ts'
import css from './PrismSettings.module.css'

export interface WallpaperSelection {
  enabled?: boolean
  source?: string
  builtinId?: string
  mediaPath?: string
  path?: string
  mediaType?: string
  steamArtworkId?: string
  steamSceneId?: string | null
}

export function WallpaperSelectionSummary({ locale, selection, actions }: {
  locale: PrismLocaleCode
  selection?: WallpaperSelection
  actions: ReactNode
}) {
  const copy = WALLPAPER_CARD_COPY[locale]
  const path = selection?.mediaPath ?? selection?.path ?? ''
  const artwork = selection?.steamSceneId || selection?.steamArtworkId
  const name = selection === undefined ? copy.loading
    : selection.source === 'builtin' ? ({
      'obsidian-caustics': copy.worldCaustics, 'daylight-blinds': copy.worldBlinds, 'liquid-mica': copy.worldMica,
    }[selection.builtinId ?? 'obsidian-caustics'] ?? copy.noSource)
    : selection.source === 'none' ? copy.noSource
    : artwork ? 'Steam #' + artwork : path ? path.trim().split(/[\\/]/).at(-1) || copy.noSource : copy.noSource
  return <div className={css.wallpaperSummary} data-prism-wallpaper-summary="">
    <div className={css.wallpaperSummaryInfo}>
      <span className={css.wallpaperSummarySwatch} aria-hidden="true" />
      <div className={css.wallpaperSummaryText} aria-live="polite" aria-atomic="true">
        <span className={css.rowHint}>{copy.selection}</span>
        <strong className={css.wallpaperSummaryName} data-prism-wallpaper-summary-name="">{name}</strong>
        {selection !== undefined && <span className={css.rowHint} data-prism-wallpaper-summary-state="">
          {translatePrism(locale, selection.enabled ? 'onLabel' : 'offLabel')}
        </span>}
      </div>
    </div>
    <div className={css.wallpaperSummaryActions}>{actions}</div>
  </div>
}
