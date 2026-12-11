// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi / Obsidian Prism beta.10; native contracts for the retained vars applier.
import type { ArtworkDna } from './optics-dna.cjs'
import type { WallpaperLayout } from './optics-layout.cjs'
import type { WallpaperOptics } from '../../../shared/wallpaper-optics.ts'

export interface WallpaperThemeProfile {
  isLight: boolean
  isWarm: boolean
  scrimRgb: number[]
  sidebarRgb: number[]
  fgRgb: number[]
  accentRgb: number[]
}
export interface WallpaperSurfaceEnvironment {
  performanceEco?: boolean
  reducedMotion?: boolean
  motion?: string
  vibe?: string
  paused?: boolean
  customized?: boolean
  dockOpen?: boolean
  splitPct?: number
  focalPoint?: { fx: number; fy: number }
  paletteData?: ArtworkDna
}
export interface WallpaperSurfaceInput extends WallpaperSurfaceEnvironment {
  optics: WallpaperOptics & { mascotResonance?: boolean }
  exposure: number
  fit: string
  blurPx: number
  mediaTag?: 'CANVAS' | 'IMG' | 'VIDEO' | 'LIVE_SCENE'
  mediaKey?: string
  dna?: ArtworkDna
  profile: WallpaperThemeProfile
  layoutMetrics: WallpaperLayout
  viewportWidth: number
}
export interface WallpaperSpectrumColor { rgb: number[]; hex: string; tuple: string }
export interface WallpaperSpectrum {
  sp0: WallpaperSpectrumColor
  sp1: WallpaperSpectrumColor
  sp2: WallpaperSpectrumColor
  sp3: WallpaperSpectrumColor
  glow0: WallpaperSpectrumColor
  glow1: WallpaperSpectrumColor
  glow2: WallpaperSpectrumColor
  glow3: WallpaperSpectrumColor
  persona: string
}
export interface WallpaperZonalTokens {
  readingAlpha: number
  sidebarAlpha: number
  topbarAlpha: number
  auxAlpha: number
  inputAlpha: number
  scrimDimAlpha: number
  lightVeilAlpha: number
  glassBlurPx: number
  glassSaturatePct: number
  surfaceMode: string
}
export interface WallpaperCohesiveTokens {
  glassRgb: number[]
  l0: number[]
  l1: number[]
  l2: number[]
  l3: number[]
  l4: number[]
  codeRgb: number[]
  codeHeadRgb: number[]
  [key: string]: unknown
}
export interface WallpaperSurfaceVisual {
  dna: ArtworkDna
  paletteData: ArtworkDna
  activeRimRgb: number[]
  tokens: WallpaperCohesiveTokens
  zonal: WallpaperZonalTokens
  dualPalette: { vibrantRgb: number[]; mutedRgb: number[]; persona: string; isMonochrome: boolean; [key: string]: unknown }
  spectrum: WallpaperSpectrum | null
  spatialZones: Record<'top' | 'left' | 'center' | 'bottom', { alpha: number; luma: number; clutter: number }>
  currentContrast: number
  currentApcaLc: number
  lowContrastWarning: boolean
  highlightRolloff: number
  coldExternalWait: boolean
  rootVars: Record<string, string>
  mediaVars: Record<string, string>
  dimVars: Record<string, string>
  themeVars: Record<string, string>
  readingVars: Record<string, string>
  shellVars: Record<string, string>
  attributes: Record<string, string | null>
  brandTokens: { hex: string; rgb: number[]; fg: string; soft: string; border: string; [key: string]: unknown } | null
  grainEnabled: boolean
  parallaxActive: boolean
  parallaxScale: number
  mediaOpacity: number
  filter: string
  focalOut: { objPos: string; fx: number; fy: number; [key: string]: unknown }
  event: { tint: string; persona: string | null; overlayBg: string; overlayFg: string; sp0: string; glow0: string; spSig: string; glowSig: string }
  micaVisual: { fx: number; fy: number; yieldShiftX: number; fit: string; blurPx: number }
  stageVisual: {
    focalOut: WallpaperSurfaceVisual['focalOut']
    moodTokens: Record<string, unknown>
    prof: WallpaperThemeProfile
    layoutMetrics: WallpaperLayout
    exposure: number
    blurPx: number
    customized: boolean
    fit: string
    vibe: string
    activeRimRgb: number[]
    tokens: WallpaperCohesiveTokens
    highlightRolloff: number
    paused: boolean
  }
}
export function resolveWallpaperSurfaceVisual(input: WallpaperSurfaceInput): WallpaperSurfaceVisual
export function createCssVarsApplier(context: {
  getInput(): WallpaperSurfaceInput | undefined
  onVisualState?(visual: WallpaperSurfaceVisual): void
}): () => WallpaperSurfaceVisual | undefined
export { createCssVarsApplier as createOpticsVarsApplier }
