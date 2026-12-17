// Obsidian Prism beta.10 wallpaper-settings-ui.js:24–32,179–202; GPL-3.0-only.
// Native adapter shows the confirmed Host selection, never an unsaved path.
import type { ReactNode } from 'react'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import type { WallpaperRuntimeStatus } from '../../shared/wallpaper-runtime-status.ts'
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

export function WallpaperSelectionSummary({ locale, selection, actions, busy = false, runtime }: {
  locale: PrismLocaleCode
  selection?: WallpaperSelection
  actions: ReactNode
  busy?: boolean
  runtime?: WallpaperRuntimeStatus
}) {
  const copy = WALLPAPER_CARD_COPY[locale]
  const path = selection?.mediaPath ?? selection?.path ?? ''
  const artwork = selection?.steamSceneId || selection?.steamArtworkId
  const status = selection?.enabled === false ? 'runtimeDisabled'
    : !runtime ? 'runtimeLoading'
    : runtime.mediaFallback || runtime.renderMode === 'fallback-builtin' ? 'runtimeFallback'
    : runtime.lastError ? 'runtimeError'
    : !runtime.enabled ? 'runtimeDisabled'
    : !runtime.mediaReady ? 'runtimeLoading'
    : runtime.renderMode === 'blob-fallback' ? 'runtimeRecovered'
    : runtime.renderMode === 'builtin' ? 'runtimeBuiltin'
    : runtime.renderMode === 'live-scene' ? 'runtimeLive'
    : runtime.mediaKind === 'video' ? 'runtimeVideo' : 'runtimeImage'
  const name = selection === undefined ? copy.loading
    : selection.source === 'builtin' ? ({
      'obsidian-caustics': copy.worldCaustics, 'daylight-blinds': copy.worldBlinds, 'liquid-mica': copy.worldMica,
    }[selection.builtinId ?? 'obsidian-caustics'] ?? copy.noSource)
    : selection.source === 'none' ? copy.noSource
    : artwork ? 'Steam #' + artwork : path ? path.trim().split(/[\\/]/).at(-1) || copy.noSource : copy.noSource
  const swatchStyle = runtime?.swatchStart || runtime?.swatchEnd
    ? { backgroundImage: `linear-gradient(135deg, ${runtime.swatchStart ?? runtime.swatchEnd}, ${runtime.swatchEnd ?? runtime.swatchStart})` }
    : undefined
  return <div className={css.wallpaperSummary} data-prism-wallpaper-summary="" aria-busy={busy}>
    <div className={css.wallpaperSummaryInfo}>
      <span className={css.wallpaperSummarySwatch} style={swatchStyle} data-prism-wallpaper-swatch-live={swatchStyle ? 'true' : undefined} aria-hidden="true" />
      <div className={css.wallpaperSummaryText} aria-live="polite" aria-atomic="true">
        <span className={css.rowHint}>{copy.selection}</span>
        <strong className={css.wallpaperSummaryName} data-prism-wallpaper-summary-name="">{name}</strong>
        {selection !== undefined && <span className={`${css.rowHint} ${css.wallpaperSummaryState}`} data-prism-wallpaper-summary-state={status}
          data-tone={status === 'runtimeFallback' ? 'warn' : status === 'runtimeError' ? 'error' : 'idle'}>
          {copy[status]}
        </span>}
      </div>
    </div>
    <div className={css.wallpaperSummaryActions}>{actions}</div>
  </div>
}
