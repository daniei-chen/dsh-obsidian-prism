export const WALLPAPER_RUNTIME_STATUS_EVENT = 'dsh:prism:wallpaper-runtime-status'

export interface WallpaperRuntimeStatus {
  enabled: boolean
  renderMode: string
  lastError: string
  mediaFallback: string
  mediaKind: 'image' | 'video'
  mediaReady: boolean
  /** The first and last safe surface colors sampled by the live renderer. */
  swatchStart?: string
  swatchEnd?: string
}

const SAFE_SWATCH_COLOR = /^(?:#[0-9a-f]{3,8}|rgba?\([^{};\n]{1,96}\)|hsla?\([^{};\n]{1,96}\)|oklch\([^{};\n]{1,96}\))$/i

function safeSwatchColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const color = value.trim()
  return color.length <= 112 && SAFE_SWATCH_COLOR.test(color) ? color : undefined
}

function readSwatchColors(doc: Document): Pick<WallpaperRuntimeStatus, 'swatchStart' | 'swatchEnd'> {
  const root = doc.documentElement
  const style = doc.defaultView?.getComputedStyle?.(root)
  const read = (...names: string[]): string | undefined => {
    for (const name of names) {
      const value = safeSwatchColor(style?.getPropertyValue(name) || root.style.getPropertyValue(name))
      if (value) return value
    }
    return undefined
  }
  const swatchStart = read('--ag-wp-glow-0', '--ag-wp-prism-0')
  const swatchEnd = read('--ag-wp-glow-3', '--ag-wp-prism-3', '--ag-wp-glow-1', '--ag-wp-prism-1')
  return swatchStart || swatchEnd ? { swatchStart: swatchStart ?? swatchEnd, swatchEnd: swatchEnd ?? swatchStart } : {}
}

export function readWallpaperRuntimeStatus(doc: Document): WallpaperRuntimeStatus | undefined {
  const root = doc.getElementById('ag-prism-wallpaper-root')
  if (!root) return undefined
  return {
    enabled: doc.documentElement.getAttribute('data-ag-prism-wallpaper') === 'on',
    renderMode: root.getAttribute('data-prism-wallpaper-render-mode') ?? 'idle',
    lastError: root.getAttribute('data-prism-wallpaper-error') ?? '',
    mediaFallback: root.getAttribute('data-prism-wallpaper-media-fallback') ?? '',
    mediaKind: root.getAttribute('data-prism-wallpaper-media-kind') === 'video' ? 'video' : 'image',
    mediaReady: runtimeMediaIsReady(root),
    ...readSwatchColors(doc),
  }
}

function runtimeMediaIsReady(root: HTMLElement): boolean {
  const mode = root.getAttribute('data-prism-wallpaper-render-mode')
  if (mode === 'idle' || mode === 'loading') return false
  if (mode === 'builtin' || mode === 'fallback-builtin') return Boolean(root.querySelector('[data-prism-wallpaper-builtin]'))
  if (mode === 'live-scene') return Boolean(root.querySelector('[data-prism-live-frame]'))
  const video = root.querySelector('video')
  if (video) return video.readyState >= 2
  const image = root.querySelector('img')
  if (image) return image.complete && image.naturalWidth > 0
  return Boolean(root.querySelector('[data-prism-live-frame]'))
}

export function parseWallpaperRuntimeStatus(value: unknown): WallpaperRuntimeStatus | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Partial<WallpaperRuntimeStatus>
  if (typeof raw.enabled !== 'boolean') return undefined
  return {
    enabled: raw.enabled,
    renderMode: typeof raw.renderMode === 'string' ? raw.renderMode : 'idle',
    lastError: typeof raw.lastError === 'string' ? raw.lastError : '',
    mediaFallback: typeof raw.mediaFallback === 'string' ? raw.mediaFallback : '',
    mediaKind: raw.mediaKind === 'video' ? 'video' : 'image',
    mediaReady: raw.mediaReady === true,
    ...(safeSwatchColor(raw.swatchStart) ? { swatchStart: safeSwatchColor(raw.swatchStart) } : {}),
    ...(safeSwatchColor(raw.swatchEnd) ? { swatchEnd: safeSwatchColor(raw.swatchEnd) } : {}),
  }
}
