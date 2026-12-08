export interface ArtworkDna { swatches?: Array<{ rgb: number[] }>; dominantRgb?: number[]; palette?: Record<string, unknown>; [key: string]: unknown }
export function buildFallbackDna(rgb: number[], light: boolean): ArtworkDna
export function analyzeArtworkDna(pixels: Uint8ClampedArray, width: number, height: number, options?: Record<string, unknown>): ArtworkDna
