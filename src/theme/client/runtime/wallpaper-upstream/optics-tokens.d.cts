import type { ArtworkDna } from './optics-dna.cjs'
export function resolveDirectorMoodTokens(mood: string, dna: ArtworkDna, light: boolean): Record<string, unknown>
export function computeZonalSmokedGlassAlphas(dna: ArtworkDna, mood: string, exposure: number, light: boolean, lock: boolean, stage?: string): Record<string, number>
export function buildMeltScrimGradient(rgb: number[], alpha: number, edgeAlpha: number, left: number, right: number, width: number, narrow?: boolean): string
export function buildClearFeatherCloudGradient(rgb: number[], alpha: number, left: number, right: number, width: number, narrow: boolean): string
export function buildLocalLightFieldCloud(rgb: number[], dna: ArtworkDna, metrics: unknown, width: number, light: boolean, curtain: boolean, mood: string): string
export function computeCrossThemeProtection(dna: ArtworkDna, light: boolean, mood: string): { highlightRolloff: number }
export function getStaticBlueNoiseUri(doc: Document): string
export function resolveFocalAndObjectPos(advanced: Record<string, unknown>, focal?: unknown, smart?: unknown, layout?: unknown): { objPos: string; fx: number; fy: number }
