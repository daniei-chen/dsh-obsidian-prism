import type { ArtworkDna } from './optics-dna.cjs'
export function resolveDirectorMoodTokens(mood: string, dna: ArtworkDna, light: boolean): Record<string, number | string>
export function computeZonalSmokedGlassAlphas(dna: ArtworkDna, mood: string, exposure: number, light: boolean, lock: boolean, stage?: string): Record<string, number>
export function buildMeltScrimGradient(rgb: number[], alpha: number, edgeAlpha: number, left: number, right: number, width: number, narrow?: boolean): string
export function getStaticBlueNoiseUri(doc: Document): string
export function resolveFocalAndObjectPos(advanced: Record<string, unknown>, focal?: unknown, smart?: unknown, layout?: unknown): { objPos: string }
