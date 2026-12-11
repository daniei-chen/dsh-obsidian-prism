export function deriveCohesiveSurfaceTokens(rgb: number[], profile: Record<string, unknown>, cohesion: number): Record<string, unknown>
export function deriveBrandAccentTokens(rgb: number[], light: boolean): Record<string, unknown>
export function solveApcaSafeReaderAlpha(panel: number[], background: number[], text: number[], target: number): number
export function computeApcaLc(text: number[], background: number[]): number
export function rgbTuple(rgb: number[]): string
export const DEFAULT_THEME_PROFILES: Record<string, { isLight: boolean; isWarm: boolean; scrimRgb: number[]; sidebarRgb: number[]; fgRgb: number[]; accentRgb: number[] }>
export const OPTICAL_PRESETS: Record<'focus' | 'balanced' | 'airy', { exposure: number; blurPx: number; zonalReadingMask: number; zonalSidebarTrans: number; dimOverlay: number }>
