/** Original Antigravity winter renderer; the implementation is retained verbatim. */
export interface OfficialSnowPalette {
  flakeRgb: string; flakeAlphaScale: number; puffRgb: string; puffAlphaScale: number
  driftTopRgba: string; driftBottomRgba: string; driftStrokeRgba?: string
}
export interface OfficialSnowRenderer {
  resize(width: number, height: number, ridge: { x: number; y: number; w: number }): void
  puff(count: number, remainingSnow: number): void
  hasActivePuffs(): boolean
  stepAndDraw(context: CanvasRenderingContext2D, seconds: number, elapsed: number, palette: OfficialSnowPalette): void
}
export function isOfficialSnowSeason(now?: Date): boolean
export function resizeOfficialSeasonalCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D | null
export function createOfficialSnowRenderer(): OfficialSnowRenderer
export const OFFICIAL_SNOW_DARK: OfficialSnowPalette
export const OFFICIAL_SNOW_LIGHT: OfficialSnowPalette
